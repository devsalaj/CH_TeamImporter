// Google Workspace Configuration
module.exports = {
    // ID of the Master Spreadsheet containing the Team URL and Target Sheet ID queue
    MASTER_SHEET_ID: '1tqodTeHbC5YnG08qzEP8s5_LEYcB06tMRbqa-XgrN_w',

    // Range to read from the Master Sheet (e.g., 'Sheet1!A2:B')
    MASTER_SHEET_RANGE: 'CricHeroes!A2:D',
    MASTER_LOG_SHEET: 'DataExtracted_CricHeroes',

    // ID of the Google Drive folder for storing player profile photos
    DRIVE_FOLDER_ID: '13Wi5VHZi5pg5RGkCBbf2JjTlzDSGm0jT',

    // Path to your Google Service Account JSON key file
    SERVICE_ACCOUNT_PATH: './service-account.json',

    // --- System Chrome Integration ---
    // Use your actual Chrome binary to bypass bot detection
    CHROME_EXECUTABLE: '/usr/bin/google-chrome'
};
