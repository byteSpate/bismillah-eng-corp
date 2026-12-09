process.env.NODE_ENV = 'test';
process.env.TZ = 'Asia/Dhaka';
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI ?? '';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
process.env.APP_DATA_DIR = './.test-app-data';
process.env.LOG_LEVEL = 'silent';
