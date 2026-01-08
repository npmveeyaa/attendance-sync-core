/**
 * @veeyaainnovatives/attendance-sync-core
 * Core attendance sync functions for syncing biometric attendance data 
 * from local database to online API
 */

const syncAttendance = require('./syncAttendance');
const syncDateRange = require('./syncDateRange');

module.exports = {
  syncAttendance,
  syncDateRange
};

