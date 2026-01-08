const moment = require('moment');

/**
 * Sync biometric attendance data from local database to online API for a date range
 * @param {string} fromDate - Start date in YYYY-MM-DD format
 * @param {string} toDate - End date in YYYY-MM-DD format
 * @param {object} options - Options object
 * @param {function} syncAttendanceFn - The syncAttendance function to use
 * @param {object} config - Configuration object
 * @returns {Promise<object>} Result object with success status and statistics
 */
async function syncDateRange(fromDate, toDate, options = {}, syncAttendanceFn, config = {}) {
  const maxDays = options.maxDays || parseInt(process.env.MAX_SYNC_DAYS) || 90;
  const logProgress = options.logProgress !== false;

  try {
    // Validate dates
    const fromMoment = moment(fromDate, 'YYYY-MM-DD', true);
    const toMoment = moment(toDate, 'YYYY-MM-DD', true);

    if (!fromMoment.isValid()) {
      const error = 'Invalid fromDate format. Use YYYY-MM-DD.';
      if (logProgress) console.error('❌', error);
      return { success: false, error };
    }

    if (!toMoment.isValid()) {
      const error = 'Invalid toDate format. Use YYYY-MM-DD.';
      if (logProgress) console.error('❌', error);
      return { success: false, error };
    }

    if (fromMoment.isAfter(toMoment)) {
      const error = 'fromDate cannot be after toDate.';
      if (logProgress) console.error('❌', error);
      return { success: false, error };
    }

    // Check date range limit
    const daysDiff = toMoment.diff(fromMoment, 'days');

    if (daysDiff > maxDays) {
      const error = `Date range too large. Maximum ${maxDays} days allowed. Requested: ${daysDiff + 1} days`;
      if (logProgress) console.error(`❌ ${error}`);
      return { success: false, error };
    }

    if (logProgress) {
      console.log(`\n🔄 Starting sync from ${fromDate} to ${toDate} (${daysDiff + 1} days)...\n`);
    }

    let successCount = 0;
    let failCount = 0;
    const failedDates = [];

    // Iterate through each date in the range
    const currentDate = fromMoment.clone();
    
    while (currentDate.isSameOrBefore(toMoment)) {
      const dateStr = currentDate.format('YYYY-MM-DD');
      
      try {
        if (logProgress) {
          console.log(`📅 Syncing date: ${dateStr}...`);
        }
        
        await syncAttendanceFn(dateStr, config);
        successCount++;
        
        if (logProgress) {
          console.log(`✅ Successfully synced: ${dateStr}\n`);
        }
      } catch (error) {
        failCount++;
        failedDates.push(dateStr);
        if (logProgress) {
          console.error(`❌ Failed to sync ${dateStr}:`, error.message || error);
          console.log(''); // Empty line for readability
        }
      }

      // Move to next day
      currentDate.add(1, 'day');
    }

    // Summary
    if (logProgress) {
      console.log('\n' + '='.repeat(50));
      console.log('📊 SYNC SUMMARY');
      console.log('='.repeat(50));
      console.log(`Date Range: ${fromDate} to ${toDate}`);
      console.log(`Total Days: ${daysDiff + 1}`);
      console.log(`✅ Successful: ${successCount}`);
      console.log(`❌ Failed: ${failCount}`);
      
      if (failedDates.length > 0) {
        console.log(`\nFailed Dates: ${failedDates.join(', ')}`);
      }
      console.log('='.repeat(50) + '\n');
    }

    return {
      success: failCount === 0,
      totalDays: daysDiff + 1,
      successCount,
      failCount,
      failedDates
    };

  } catch (error) {
    const errorMsg = error.message || error;
    if (logProgress) {
      console.error('❌ Error in syncDateRange:', error);
    }
    return { success: false, error: errorMsg };
  }
}

module.exports = syncDateRange;

