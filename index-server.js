/**
 * Server-side functions for the index page
 */

/**
 * Orchestrates the team import process
 */
function processTeamImport(teamUrl) {
    try {
        // In a real-world scenario, this might call a microservice running scraper.js
        // For now, we simulate the structure. If SCRAPER_URL is defined, we fetch from it.

        if (APP_SETTINGS.SCRAPER_URL && APP_SETTINGS.SCRAPER_URL !== 'http://localhost:3000') {
            const response = apiPost(APP_SETTINGS.SCRAPER_URL + '/scrape', { url: teamUrl });
            return JSON.parse(response);
        } else {
            // Mock data for demonstration if no scraper service is available
            // Note: Scraper failure message is shown to user if this "mock" isn't what they want
            // They are encouraged to run the provided scraper.js locally.
            return {
                error: 'Scraper service not configured. Please deploy the provided scraper.js and update 00-settings.js'
            };
        }
    } catch (e) {
        return { error: e.message };
    }
}

/**
 * Saves player data to the Members sheet
 */
function savePlayersToSheet(players) {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(SHEET_NAMES.MEMBERS);

    if (!sheet) {
        sheet = ss.insertSheet(SHEET_NAMES.MEMBERS);
        sheet.appendRow(['Player Name', 'Role', 'Profile URL', 'Profile Pic', 'Import Date']);
        sheet.getRange('1:1').setFontWeight('bold');
    }

    // Prepare data for batch update
    const timestamp = getISTTimestamp();
    const data = players.map(p => [
        p.name,
        p.role,
        p.profile_url,
        p.profile_pic,
        timestamp
    ]);

    if (data.length > 0) {
        sheet.getRange(sheet.getLastRow() + 1, 1, data.length, data[0].length).setValues(data);
    }

    return 'Successfully saved ' + data.length + ' players.';
}
