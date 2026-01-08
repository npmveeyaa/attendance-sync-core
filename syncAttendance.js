const sql = require('mssql');
const axios = require('axios');
const moment = require('moment');

/**
 * Sync biometric attendance data from local database to online API for a single date
 * @param {string} inputDate - Date in YYYY-MM-DD format (optional, defaults to today)
 * @param {object} config - Configuration object with database and API settings
 * @returns {Promise<void>}
 */
async function syncAttendance(inputDate = "", config = {}) {
  // Use provided config or fallback to environment variables
  const mssqlConfig = config.mssql || {
    user: process.env.MSSQL_USER,
    password: process.env.MSSQL_PASSWORD,
    server: process.env.MSSQL_SERVER,
    database: process.env.MSSQL_DATABASE,
    options: {
      encrypt: true,
      trustServerCertificate: true,
    },
  };

  const externalApiUrl = config.externalApiUrl || process.env.EXTERNAL_API_URL;
  const apiSecretToken = config.apiSecretToken || process.env.API_SECRET_TOKEN;
  // Mode: 'essl' (dynamic month/year) or 'single' (single table)
  const mode = config.mode || process.env.TABLE_MODE || 'essl'; // Default to 'essl' for backward compatibility
  const tableName = config.tableName || null; // Direct table name (required for 'single' mode)
  const attendanceTableAlias = config.attendanceTableAlias || process.env.ATTENDANCE_TABLE_ALIAS_NAME;
  const empIdCol = config.empIdCol || process.env.EMP_ID_COL_NAME;
  const dateTimeCol = config.dateTimeCol || process.env.TRAN_DATE_TIME_COL_NAME;
  const tableNamePattern = config.tableNamePattern || config.getTableName; // Custom function or pattern (optional)

  try {
    // Validate database configuration
    if (!mssqlConfig.server || !mssqlConfig.user || !mssqlConfig.password || !mssqlConfig.database) {
      throw new Error('Database configuration is missing. Please provide MSSQL_SERVER, MSSQL_USER, MSSQL_PASSWORD, and MSSQL_DATABASE.');
    }

    const dateMoment = (inputDate && inputDate != "") ? moment(inputDate, 'YYYY-MM-DD', true) : moment();

    // Validate date
    if (!dateMoment.isValid()) {
      throw new Error('Invalid date format. Use YYYY-MM-DD.');
    }

    const today = dateMoment.format('YYYY-MM-DD');
    const currentMonth = dateMoment.month() + 1; // moment is 0-indexed
    const currentYear = dateMoment.year();
    
    // Determine table name based on mode
    let finalTableName;
    
    if (mode === 'single') {
      // Single table mode: use provided table name directly
      if (!tableName) {
        throw new Error('Table name is required for single table mode. Please provide tableName in config.');
      }
      finalTableName = tableName;
    } else if (mode === 'essl' || mode === 'dynamic') {
      // ESSL/Dynamic mode: construct table name based on month and year
      if (typeof tableNamePattern === 'function') {
        // Custom function to generate table name
        finalTableName = tableNamePattern(dateMoment, { month: currentMonth, year: currentYear, date: today });
      } else if (tableNamePattern) {
        // Custom pattern string (e.g., "Attendance_{month}_{year}")
        finalTableName = tableNamePattern
          .replace('{alias}', attendanceTableAlias || '')
          .replace('{month}', currentMonth)
          .replace('{year}', currentYear)
          .replace('{date}', today);
      } else if (attendanceTableAlias) {
        // Default pattern: {alias}{month}_{year}
        finalTableName = `${attendanceTableAlias}${currentMonth}_${currentYear}`;
      } else {
        throw new Error('Table alias is required for ESSL mode. Please provide attendanceTableAlias in config or set ATTENDANCE_TABLE_ALIAS_NAME in environment variables.');
      }
    } else {
      throw new Error(`Invalid mode: ${mode}. Mode must be 'single' or 'essl' (or 'dynamic').`);
    }

    // Connect to MS-SQL
    try {
      await sql.connect(mssqlConfig);
    } catch (dbError) {
      // Check for specific database connection errors
      if (dbError.message && dbError.message.includes('config.server')) {
        throw new Error('Database connection failed: Server configuration is missing or invalid. Please check MSSQL_SERVER.');
      } else if (dbError.code === 'ETIMEDOUT' || dbError.code === 'ECONNREFUSED') {
        throw new Error('Database connection failed: Cannot connect to database server. Please check if the database server is running and accessible.');
      } else if (dbError.code === 'ELOGIN') {
        throw new Error('Database connection failed: Invalid username or password. Please check MSSQL_USER and MSSQL_PASSWORD.');
      } else {
        throw new Error(`Database connection failed: ${dbError.message || 'Unknown error'}`);
      }
    }

    // Construct and run the query
    const query = `
      SELECT 
        ${empIdCol} AS EmployeeID,
        MIN(${dateTimeCol}) AS FirstIn,
        MAX(${dateTimeCol}) AS LastOut
      FROM ${finalTableName}
      WHERE CONVERT(DATE, ${dateTimeCol}) = '${today}'
      GROUP BY ${empIdCol}
    `;

    const result = await sql.query(query);

    if (result.recordset.length > 0) {
      const payload = {
        date: today,
        data: result.recordset,
      };

      if (config.logPayload !== false) {
        console.log('Payload:', payload);
      }

      // Post to external API
      if (!externalApiUrl || !apiSecretToken) {
        throw new Error('External API configuration is missing. Please provide EXTERNAL_API_URL and API_SECRET_TOKEN.');
      }

      const apiResponse = await axios.post(
        externalApiUrl,
        payload,
        {
          headers: {
            Authorization: `Bearer ${apiSecretToken}`,
          },
        }
      );

      if (config.logResponse !== false) {
        console.log('External API Response:', apiResponse.data);
      }
    } else {
      if (config.logNoData !== false) {
        console.log(`No attendance data found for ${today}.`);
      }
    }

    await sql.close();
  } catch (error) {
    console.error('Error syncing attendance:', error);
    // Re-throw the error so it can be caught by the caller
    throw error;
  }
}

module.exports = syncAttendance;

