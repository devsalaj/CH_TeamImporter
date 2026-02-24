const { google } = require('googleapis');
const fs = require('fs');
const config = require('./config');

async function testSheet() {
    const auth = new google.auth.GoogleAuth({
        keyFile: config.SERVICE_ACCOUNT_PATH,
        scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
    });
    const sheets = google.sheets({ version: 'v4', auth });

    console.log(`Reading Master Sheet: ${config.MASTER_SHEET_ID}`);
    const response = await sheets.spreadsheets.values.get({
        spreadsheetId: config.MASTER_SHEET_ID,
        range: config.MASTER_SHEET_RANGE,
    });

    const rows = response.data.values;
    if (!rows || rows.length === 0) {
        console.log('No data found.');
        return;
    }

    console.log('--- Full Master Sheet Row Structure ---');
    rows.forEach((row, i) => {
        console.log(`\nRow ${i + 2}:`);
        row.forEach((cell, j) => {
            console.log(`  [Index ${j}] -> ${cell}`);
        });
    });
}

testSheet().catch(console.error);
