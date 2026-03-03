const puppeteer = require('puppeteer'); // Use standard puppeteer
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { google } = require('googleapis');
const config = require('./config');

class CricHeroesScraper {
    async init() {
        console.log("Launching browser (Legacy Stealth Mode)...");
        const userDataDir = path.join(__dirname, 'chrome-data');

        // --- Added: Cleanup stale lockfiles if they exist ---
        const lockFiles = ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'lockfile'];
        lockFiles.forEach(file => {
            const lockPath = path.join(userDataDir, file);
            try {
                fs.rmSync(lockPath, { force: true });
            } catch (e) {
                // Ignore errors
            }
        });

        const executablePath = config.CHROME_EXECUTABLE && fs.existsSync(config.CHROME_EXECUTABLE)
            ? config.CHROME_EXECUTABLE
            : undefined;

        if (config.CHROME_EXECUTABLE && !executablePath) {
            console.warn(`⚠️ Warning: Configured Chrome path not found: ${config.CHROME_EXECUTABLE}`);
            console.warn(`Falling back to default Puppeteer browser.`);
        }

        this.browser = await puppeteer.launch({
            headless: false,
            executablePath: executablePath,
            userDataDir: userDataDir,
            args: [
                '--start-maximized',
                '--disable-features=IsolateOrigins,site-per-process'
            ],
            defaultViewport: null
        });
    }

    async close() {
        if (this.browser) await this.browser.close();
        console.log("Browser closed.");
    }

    async applyLegacyStealth(page) {
        await page.evaluateOnNewDocument(() => {
            Object.defineProperty(navigator, 'webdriver', { get: () => false });
        });
        await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36');
    }

    async handleBotCheck(page, context = "page") {
        const title = await page.title();
        if (title.includes('Just a moment') || title.includes('Attention Required') || title.includes('Cloudflare')) {
            console.warn(`\n🚨 BOT CHECK DETECTED on ${context}!`);
            console.warn(`👉 ACTION: Please click the 'Verify you are human' box in the visible browser window.`);
            console.warn(`The scraper will wait for you to solve it...\n`);
            return true;
        }
        return false;
    }

    async waitForBotSolve(page, selector, timeout = 300000) {
        const startTime = Date.now();
        while (Date.now() - startTime < timeout) {
            try {
                const element = await page.$(selector);
                if (element) {
                    console.log(`✅ Human verification successful! Proceeding...`);
                    return true;
                }
            } catch (e) { }

            // Re-check title to see if we are still stuck
            const title = await page.title();
            if (!title.includes('Just a moment') && !title.includes('Attention Required')) {
                // We moved past the challenge page but selector might not be there yet
                try {
                    await page.waitForSelector(selector, { timeout: 5000 });
                    return true;
                } catch (e) { }
            }

            await new Promise(r => setTimeout(r, 3000));
        }
        throw new Error(`Timeout waiting for human solve on selector: ${selector}`);
    }

    async scrapePlayerStats(player) {
        if (!player.profile_url) return player;

        const maxRetries = 2; // Increased to allow for more patience on zeros
        let attempt = 0;
        let success = false;
        let stats = { ...player, matches: '0', runs: '0', wickets: '0' };

        while (attempt <= maxRetries && !success) {
            if (attempt > 0) console.log(` [RETRY ${attempt}] Re-fetching stats for ${player.name} (Previous attempt had 0 stats or failed)...`);
            else console.log(` Deep scraping stats for: ${player.name}`);

            const page = await this.browser.newPage();
            try {
                await this.applyLegacyStealth(page);
                await page.setViewport({ width: 1280, height: 800 });
                // Use networkidle2 for retries to ensure all JS loads
                const waitStrategy = attempt === 0 ? 'domcontentloaded' : 'networkidle2';
                await page.goto(player.profile_url, { waitUntil: waitStrategy, timeout: 60000 });

                // Check for bot
                if (await this.handleBotCheck(page, `Player: ${player.name} (Attempt ${attempt + 1})`)) {
                    await this.waitForBotSolve(page, 'span, p, div, strong');
                }

                // Extra wait: even longer on retries
                const waitTime = attempt === 0 ? 3000 : 8000;
                await new Promise(r => setTimeout(r, waitTime));

                const result = await page.evaluate(() => {
                    const data = {
                        matches: '0', runs: '0', wickets: '0',
                        tags: '', batting_style: '', bowling_style: '',
                        place: ''
                    };

                    const labels = Array.from(document.querySelectorAll('span, p, div, strong'));
                    const findStat = (text) => {
                        const label = labels.find(el => el.innerText.trim() === text);
                        if (label && label.parentElement) {
                            const val = label.parentElement.innerText.replace(text, '').trim();
                            return val || '0';
                        }
                        return null;
                    };

                    data.matches = findStat('Matches') || '0';
                    data.runs = findStat('Runs') || '0';
                    data.wickets = findStat('Wickets') || '0';

                    // 1. Tags: Specific class provided by user
                    const tagContainer = document.querySelector('.sc-a68590c1-10.chkPIg');
                    if (tagContainer) {
                        data.tags = Array.from(tagContainer.querySelectorAll('a'))
                            .map(a => a.innerText.trim())
                            .filter(t => t && t.toLowerCase() !== 'blogs')
                            .join(', ');
                    }

                    // 2. Place: Specific class provided by user
                    const placeContainer = document.querySelector('.sc-a68590c1-6.eeHps');
                    if (placeContainer) {
                        const firstSpan = placeContainer.querySelector('span');
                        if (firstSpan) data.place = firstSpan.innerText.trim();
                    }

                    // 3. Batting/Bowling Styles: Specific classes provided by user
                    const battingEl = document.querySelector('.sc-a68590c1-7.fzzaSp .sc-a68590c1-8.gFdzQo');
                    if (battingEl) data.batting_style = battingEl.innerText.trim();

                    const bowlingEl = document.querySelector('.sc-a68590c1-8.STSfp');
                    if (bowlingEl) data.bowling_style = bowlingEl.innerText.trim();

                    // 4. Profile Picture: Specific class or tag
                    const imgEl = document.querySelector('.sc-a68590c1-3.eZREfD img');
                    if (imgEl) data.profile_pic = imgEl.src;

                    // 5. Overwrite Name if needed (though we usually have it from the link)
                    const nameContainer = document.querySelector('.sc-a68590c1-5.cysdYv');
                    if (nameContainer) {
                        const firstSpan = nameContainer.querySelector('span');
                        if (firstSpan) data.name = firstSpan.innerText.trim();
                    }

                    return data;
                });

                if (result) {
                    stats = { ...player, ...result };
                    // SUCCESS condition: result is not null AND at least one stat is non-zero
                    // We only "accept" all-zeros on the final attempt
                    const isAllZero = stats.matches === '0' && stats.runs === '0' && stats.wickets === '0';

                    if (!isAllZero || attempt === maxRetries) {
                        success = true;
                        if (attempt > 0) {
                            if (isAllZero) console.log(` [FINAL] Accepted 0 stats for ${player.name} after ${attempt + 1} attempts.`);
                            else console.log(` [FIXED] Stats found for ${player.name} on attempt ${attempt + 1}.`);
                        }
                    } else {
                        console.warn(` [WARN] All-zero stats detected for ${player.name}, retrying...`);
                    }
                } else {
                    console.warn(` [WARN] No stat elements found for ${player.name} on attempt ${attempt + 1}, retrying...`);
                }
            } catch (e) {
                console.error(` [ERROR] Scraping stats for ${player.name} (Attempt ${attempt + 1}) failed: ${e.message}`);
            } finally {
                await page.close();
                attempt++;
            }
        }

        return stats;
    }

    async scrapeTeamMembers(teamUrl, targetId, forceRedo = false) {
        const page = await this.browser.newPage();
        const workspace = new GoogleWorkspaceManager();

        // Pipe browser console to terminal
        page.on('console', msg => console.log('PAGE LOG:', msg.text()));

        try {
            await this.applyLegacyStealth(page);
            await page.setViewport({ width: 1920, height: 1080 });

            if (!teamUrl || typeof teamUrl !== 'string' || !teamUrl.startsWith('http')) {
                throw new Error(`Invalid Team URL provided: "${teamUrl}"`);
            }

            // --- Resume Logic: Check existing progress ---
            let syncedUrls = [];
            if (targetId && !forceRedo) {
                console.log(`[RESUME] Checking existing progress in sheet ${targetId}...`);
                syncedUrls = await workspace.getSyncedPlayerUrls(targetId);
                if (syncedUrls.length > 0) console.log(`[RESUME] Found ${syncedUrls.length} players already synced. Skipping them.`);
            }

            console.log(`Navigating to: ${teamUrl}`);
            const membersUrl = teamUrl.includes('/members') ? teamUrl : `${teamUrl.replace(/\/+$/, '')}/members`;
            await page.goto(membersUrl, { waitUntil: 'networkidle2', timeout: 60000 });

            if (await this.handleBotCheck(page, `Team Members List`)) {
                await this.waitForBotSolve(page, 'a[href*="/player-profile/"]');
            }

            console.log(`[DEBUG] Waiting 10s for Page to settle...`);
            await new Promise(r => setTimeout(r, 10000));

            const playersList = await page.evaluate(() => {
                const results = [];
                const links = document.querySelectorAll('a');
                const profileLinks = Array.from(links).filter(a => a.href && a.href.includes('/player-profile/'));

                profileLinks.forEach(link => {
                    const card = link.closest('div[class*="pmd-card"], [id^="member_"], .card, div');
                    let name = '';
                    let teamRole = 'Player';
                    let levels = [];
                    let img = '';

                    if (card) {
                        const nameEl = card.querySelector('h3, h4, .pmd-display1');
                        if (nameEl) name = nameEl.innerText.replace(/PRO$/i, '').trim();
                        else name = link.innerText.split('\n')[0].trim();

                        const roleEl = card.querySelector('.pmd-display2, .pmd-card-subtitle-text, .player-role');
                        if (roleEl) teamRole = roleEl.innerText.trim();

                        const knownLevels = ['HARD HITTER', 'DESTROYER', 'ACCUMULATOR', 'MISER', 'STEADY BATTER', 'CLASSICIST', 'WORKHORSE', 'GOLDEN ARM', 'ASPIRANT', 'PRO'];
                        const cardText = card.innerText.toUpperCase();
                        knownLevels.forEach(lvl => {
                            if (cardText.includes(lvl) && !levels.includes(lvl)) levels.push(lvl);
                        });

                        const imgEl = card.querySelector('img');
                        if (imgEl) img = imgEl.src;
                    } else {
                        name = link.innerText.split('\n')[0].trim();
                    }

                    const blockedNames = ['PROFILE', 'VIEW PROFILE', 'FOLLOW', 'PRO', 'FOLLOWING'];
                    const isBlocked = blockedNames.includes(name.toUpperCase());

                    if (name && name.length > 2 && !isBlocked && !results.some(r => r.profile_url === link.href)) {
                        results.push({ name, team_role: teamRole, levels: levels.join(', '), profile_pic: img, profile_url: link.href });
                    }
                });
                return results;
            });

            // Deduplicate and filter already synced
            const seen = new Set();
            const extractId = (url) => {
                if (!url) return null;
                const parts = url.split('/player-profile/');
                return parts.length > 1 ? parts[1].replace(/\/+$/, '').split('?')[0] : url;
            };

            const normalizedSyncedIds = syncedUrls.map(extractId).filter(Boolean);

            const uniquePlayers = playersList.filter(p => {
                if (!p.profile_url) return false;
                const normalizedProfileId = extractId(p.profile_url);
                const isSynced = normalizedSyncedIds.includes(normalizedProfileId);
                if (p.name && !seen.has(p.name) && p.profile_url && !isSynced) {
                    seen.add(p.name);
                    return true;
                }
                return false;
            });

            if (uniquePlayers.length === 0) {
                console.log(`✨ All team members are already up to date! (Total: ${syncedUrls.length})`);
                return { scraped: [], total: syncedUrls.length };
            }

            console.log(`Found ${syncedUrls.length} existing players. Scraping ${uniquePlayers.length} new players. Starting batches...`);

            // Initialize sheet headers if needed
            if (targetId) await workspace.ensureSheetInitialized(targetId);

            const detailedPlayers = [];
            const BATCH_SIZE = 10;
            let currentBatch = [];

            for (let i = 0; i < uniquePlayers.length; i++) {
                const player = uniquePlayers[i];

                // Randomized jitter
                const jitter = 4000 + Math.random() * 3000;
                await new Promise(r => setTimeout(r, jitter));

                const detailedPlayer = await this.scrapePlayerStats(player);
                detailedPlayers.push(detailedPlayer);
                currentBatch.push(detailedPlayer);

                // --- Sync Batch ---
                if (currentBatch.length === BATCH_SIZE || i === uniquePlayers.length - 1) {
                    console.log(`[BATCH] Syncing ${currentBatch.length} players to Google Sheets...`);
                    await workspace.appendPlayersToSheet(targetId, currentBatch);
                    currentBatch = []; // Reset batch
                }

                // Session break every 25 players
                if ((i + 1) % 25 === 0) {
                    console.log(`\n⏸ Taking a 15s session break...\n`);
                    await new Promise(r => setTimeout(r, 15000));
                }
            }
            return { scraped: detailedPlayers, total: syncedUrls.length + uniquePlayers.length };
        } finally {
            await page.close();
        }
    }
}

class GoogleWorkspaceManager {
    constructor() {
        if (!fs.existsSync(config.SERVICE_ACCOUNT_PATH)) {
            throw new Error(`Service account file not found at ${config.SERVICE_ACCOUNT_PATH}. Please provide the JSON key file. `);
        }
        const auth = new google.auth.GoogleAuth({
            keyFile: config.SERVICE_ACCOUNT_PATH,
            scopes: [
                'https://www.googleapis.com/auth/spreadsheets',
                'https://www.googleapis.com/auth/drive.file'
            ],
        });
        this.sheets = google.sheets({ version: 'v4', auth });
        this.drive = google.drive({ version: 'v3', auth });
    }

    async getMasterQueue() {
        try {
            console.log(`Reading Master Sheet: ${config.MASTER_SHEET_ID}`);
            const response = await this.sheets.spreadsheets.values.get({
                spreadsheetId: config.MASTER_SHEET_ID,
                range: config.MASTER_SHEET_RANGE,
            });
            return response.data.values || [];
        } catch (e) {
            console.error(`[CRITICAL] Master Sheet Read Failed: ${e.message}`);
            return [];
        }
    }

    async getOrCreateFolder(folderName) {
        try {
            const response = await this.drive.files.list({
                q: `name = '${folderName}' and '${config.DRIVE_FOLDER_ID}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
                fields: 'files(id)',
            });
            if (response.data.files && response.data.files.length > 0) {
                return response.data.files[0].id;
            }
            const folder = await this.drive.files.create({
                requestBody: {
                    name: folderName,
                    mimeType: 'application/vnd.google-apps.folder',
                    parents: [config.DRIVE_FOLDER_ID]
                },
                fields: 'id'
            });
            return folder.data.id;
        } catch (e) {
            console.error(`[DRIVE ERROR] Error managing folder ${folderName}:`, e.message);
            return config.DRIVE_FOLDER_ID;
        }
    }

    async checkSheetExists(spreadsheetId, sheetName) {
        try {
            const ss = await this.sheets.spreadsheets.get({ spreadsheetId });
            return ss.data.sheets.some(s => s.properties.title === sheetName);
        } catch (e) {
            return false;
        }
    }

    async uploadToDrive(fileName, imageUrl, targetFolderId) {
        try {
            const response = await axios.get(imageUrl, { responseType: 'arraybuffer' });
            const media = {
                mimeType: 'image/jpeg',
                body: fs.createReadStream(this.saveTempImage(fileName, response.data))
            };
            const file = await this.drive.files.create({
                requestBody: {
                    name: fileName,
                    parents: [targetFolderId || config.DRIVE_FOLDER_ID]
                },
                media: media,
                fields: 'id, webViewLink'
            });
            await this.drive.permissions.create({
                fileId: file.data.id,
                requestBody: { role: 'reader', type: 'anyone' }
            });
            return file.data.webViewLink;
        } catch (e) {
            if (e.message.includes('quota')) {
                console.error(`[DRIVE ERROR] Storage Quota Exceeded for Service Account. FIX: Create a "Shared Drive", add Service Account as member, and use a folder ID from there.`);
            } else {
                console.error(`[DRIVE ERROR] Upload failed for ${fileName}: ${e.message}`);
            }
            return imageUrl;
        }
    }

    saveTempImage(name, data) {
        const tempPath = path.join(__dirname, `${name.replace(/[^a-z0-9]/gi, '_')}.jpg`);
        fs.writeFileSync(tempPath, Buffer.from(data));
        return tempPath;
    }

    async getSyncedPlayerUrls(spreadsheetId) {
        const sheetName = 'CricHeroes_Players';
        try {
            const response = await this.sheets.spreadsheets.values.get({
                spreadsheetId,
                range: `${sheetName}!J:J`, // Profile URL is Column J
            });
            const rows = response.data.values || [];
            // Skip header and return URLs
            return rows.slice(1).map(r => r[0]).filter(Boolean);
        } catch (e) {
            return []; // Sheet might not exist yet
        }
    }

    async appendPlayersToSheet(spreadsheetId, players) {
        const sheetName = 'CricHeroes_Players';
        const values = players.map(p => [
            p.name,
            p.tags || '',
            p.batting_style || '',
            p.bowling_style || '',
            p.place || '',
            p.team_role || 'Player',
            p.matches || '0',
            p.runs || '0',
            p.wickets || '0',
            p.profile_url,
            p.profile_pic
        ]);

        try {
            await this.sheets.spreadsheets.values.append({
                spreadsheetId,
                range: `${sheetName}!A:K`,
                valueInputOption: 'RAW',
                requestBody: { values }
            });
            console.log(`[SUCCESS] Appended batch of ${players.length} players to ${spreadsheetId}`);
        } catch (e) {
            console.error(`[SHEETS ERROR] Append failed for ${spreadsheetId}: ${e.message}`);
        }
    }

    async ensureSheetInitialized(spreadsheetId) {
        const sheetName = 'CricHeroes_Players';
        const headers = [["Name", "CH Tags", "Batting Style", "Bowling Style", "Place", "Role", "Matches", "Runs", "Wickets", "Profile URL", "Profile Pic", "Team Levels"]];
        try {
            const ss = await this.sheets.spreadsheets.get({ spreadsheetId });
            const existingSheet = ss.data.sheets.find(s => s.properties.title === sheetName);

            if (!existingSheet) {
                console.log(`Creating sheet: ${sheetName}`);
                await this.sheets.spreadsheets.batchUpdate({
                    spreadsheetId,
                    requestBody: {
                        requests: [{ addSheet: { properties: { title: sheetName } } }]
                    }
                });
                // Write headers
                await this.sheets.spreadsheets.values.update({
                    spreadsheetId,
                    range: `${sheetName}!A1`,
                    valueInputOption: 'RAW',
                    requestBody: { values: headers }
                });
            } else {
                // If it exists, check if headers are there by reading A1
                const res = await this.sheets.spreadsheets.values.get({
                    spreadsheetId,
                    range: `${sheetName}!A1:A1`
                });
                if (!res.data.values || res.data.values.length === 0) {
                    await this.sheets.spreadsheets.values.update({
                        spreadsheetId,
                        range: `${sheetName}!A1`,
                        valueInputOption: 'RAW',
                        requestBody: { values: headers }
                    });
                }
            }
        } catch (e) {
            console.error(`[SHEETS ERROR] Ensure init failed: ${e.message}`);
        }
    }

    async updateTargetSheet(spreadsheetId, players, forceRedo = false) {
        const sheetName = 'CricHeroes_Players';
        const values = [
            ["Name", "CH Tags", "Batting Style", "Bowling Style", "Role", "Matches", "Runs", "Wickets", "Profile URL", "Profile Pic", "Team Levels"],
            ...players.map(p => [
                p.name,
                p.tags || '',
                p.batting_style || '',
                p.bowling_style || '',
                p.team_role || 'Player',
                p.matches || '0',
                p.runs || '0',
                p.wickets || '0',
                p.profile_url,
                p.profile_pic,
                p.levels || ''
            ])
        ];
        try {
            console.log(`Syncing to Target SSD: ${spreadsheetId}`);
            const ss = await this.sheets.spreadsheets.get({ spreadsheetId });
            const existingSheet = ss.data.sheets.find(s => s.properties.title === sheetName);
            const sheetExists = !!existingSheet;

            if (sheetExists && forceRedo) {
                console.log(`[FORCE REDO] Deleting existing sheet to start fresh...`);
                await this.sheets.spreadsheets.batchUpdate({
                    spreadsheetId,
                    requestBody: {
                        requests: [{ deleteSheet: { sheetId: existingSheet.properties.sheetId } }]
                    }
                });
            }

            if (!sheetExists || forceRedo) {
                console.log(`Creating sheet: ${sheetName}`);
                await this.sheets.spreadsheets.batchUpdate({
                    spreadsheetId,
                    requestBody: {
                        requests: [{ addSheet: { properties: { title: sheetName } } }]
                    }
                });
            } else {
                // Clear existing content to avoid stale rows
                await this.sheets.spreadsheets.values.clear({
                    spreadsheetId,
                    range: `${sheetName}!A:Z`
                });
            }

            await this.sheets.spreadsheets.values.update({
                spreadsheetId,
                range: `${sheetName}!A1`,
                valueInputOption: 'RAW',
                requestBody: { values }
            });
            console.log(`[SUCCESS] Updated ${sheetName} in ${spreadsheetId}`);
        } catch (e) {
            console.error(`[SHEETS ERROR] Failed to update ${spreadsheetId}: ${e.message}`);
        }
    }

    async updateSinglePlayerStat(spreadsheetId, player) {
        const sheetName = 'CricHeroes_Players';
        try {
            // Extra safety: ensure sheet exists before reading
            await this.ensureSheetInitialized(spreadsheetId);

            const response = await this.sheets.spreadsheets.values.get({
                spreadsheetId,
                range: `${sheetName}!A:G`,
            });
            const rows = response.data.values || [];
            // Find row by name (Column A)
            const rowIndex = rows.findIndex(r => r[0].trim() === player.name.trim());

            if (rowIndex === -1) {
                console.error(`[SHEETS ERROR] Player ${player.name} not found in sheet.`);
                return;
            }

            // Update CH Tags (B), Batting (C), Bowling (D), Place (E), Role (F), Matches (G), Runs (H), Wickets (I), Profile URL (J), Profile Pic (K)
            // rowIndex is 0-based, Sheets is 1-based
            const range = `${sheetName}!B${rowIndex + 1}:K${rowIndex + 1}`;
            const values = [[
                player.tags || '',
                player.batting_style || '',
                player.bowling_style || '',
                player.place || '',
                player.team_role || 'Player',
                player.matches || '0',
                player.runs || '0',
                player.wickets || '0',
                player.profile_url || '',
                player.profile_pic || ''
            ]];

            console.log(`[DEBUG] Final payload for ${player.name}:`, JSON.stringify(values[0]));

            await this.sheets.spreadsheets.values.update({
                spreadsheetId,
                range,
                valueInputOption: 'RAW',
                requestBody: { values }
            });
            console.log(`[SUCCESS] Updated single player stats: ${player.name}`);
        } catch (e) {
            console.error(`[SHEETS ERROR] Failed to update player ${player.name}: ${e.message}`);
        }
    }

    async logExtractionComplete(leagueName, teamUrl, playerCount) {
        const timestamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
        try {
            await this.sheets.spreadsheets.values.append({
                spreadsheetId: config.MASTER_SHEET_ID,
                range: `${config.MASTER_LOG_SHEET}!A:D`,
                valueInputOption: 'RAW',
                requestBody: {
                    values: [[leagueName || 'Unknown League', teamUrl, timestamp, playerCount]]
                }
            });
            console.log(`[LOG] Extraction marked complete for ${teamUrl} (${playerCount} players) in Master Sheet`);
        } catch (e) {
            console.error(`[LOG ERROR] Failed to log completion for ${teamUrl}:`, e.message);
        }
    }
}

// Execution Logic
async function runAutomation() {
    const scraper = new CricHeroesScraper();
    const workspace = new GoogleWorkspaceManager();

    await scraper.init();
    const queue = await workspace.getMasterQueue();
    console.log(`Processing queue: ${queue.length} rows found.`);

    for (const row of queue) {
        let leagueName = (row[0] || '').trim();
        let folderName = leagueName; // Reuse league name for folder
        let targetId = (row[2] || '').trim();
        let teamUrl = (row[3] || '').trim();

        if (!teamUrl || !targetId) {
            console.warn(`[SKIP] Missing URL or ID for ${leagueName}`);
            continue;
        }

        console.log(`--- Starting Team: ${leagueName} ---`);
        console.log(`URL: ${teamUrl}, SSD: ${targetId}`);
        try {
            let targetFolderId = config.DRIVE_FOLDER_ID;
            if (folderName) {
                console.log(`Using Team Folder: ${folderName}`);
                targetFolderId = await workspace.getOrCreateFolder(folderName);
            }

            const result = await scraper.scrapeTeamMembers(teamUrl, targetId);
            if (result && result.total > 0) {
                await workspace.logExtractionComplete(leagueName, teamUrl, result.total);
            } else {
                console.warn(`No players found for ${teamUrl}`);
            }
        } catch (e) {
            console.error(`Error processing ${teamUrl}:`, e.message);
        }
    }

    await scraper.close();
}

if (require.main === module) {
    runAutomation().catch(err => {
        console.error("CRITICAL ERROR:");
        console.error(err.stack || err);
        process.exit(1);
    });
}

module.exports = { CricHeroesScraper, GoogleWorkspaceManager };
