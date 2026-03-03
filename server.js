const express = require('express');
const path = require('path');
const { CricHeroesScraper, GoogleWorkspaceManager } = require('./scraper');
const config = require('./config');
const { spawn } = require('child_process');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'dashboard')));

// --- SSE Log Broadcaster ---
let sseClients = [];
let isRunning = false;
let isLoginActive = false;
let currentJob = null;

function broadcast(type, data) {
    const msg = `data: ${JSON.stringify({ type, ...data })}\n\n`;
    sseClients.forEach(res => res.write(msg));
}

// Patch console.log to also broadcast to SSE clients
const originalLog = console.log;
const originalWarn = console.warn;
const originalError = console.error;

function patchedLog(...args) {
    originalLog(...args);
    broadcast('log', { level: 'info', text: args.join(' ') });
}
function patchedWarn(...args) {
    originalWarn(...args);
    broadcast('log', { level: 'warn', text: args.join(' ') });
}
function patchedError(...args) {
    originalError(...args);
    broadcast('log', { level: 'error', text: args.join(' ') });
}

// --- API Routes ---

// SSE endpoint for live logs
app.get('/api/logs', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    sseClients.push(res);
    req.on('close', () => {
        sseClients = sseClients.filter(c => c !== res);
    });
});

// Get the scraping queue from Master Sheet
app.get('/api/queue', async (req, res) => {
    try {
        const workspace = new GoogleWorkspaceManager();
        const rows = await workspace.getMasterQueue();
        const queueData = await Promise.all(rows.map(async (row, i) => {
            const leagueName = row[0]; // Column A
            const targetId = row[2]; // Column C
            const teamUrl = row[3]; // Column D

            // Validate basic presence and format
            if (!teamUrl || typeof teamUrl !== 'string' || !teamUrl.startsWith('http') || !targetId) {
                return null;
            }

            // NEW: Check if the sheet actually exists in the target SS
            const sheetExists = await workspace.checkSheetExists(targetId, 'CricHeroes_Players');

            return { id: i, leagueName: leagueName || `Row ${i + 2}`, teamUrl, targetId, sheetExists };
        }));

        const queue = queueData.filter(r => r !== null);
        res.json({ success: true, queue });
    } catch (e) {
        res.json({ success: false, error: e.message });
    }
});

// Get extraction history from DataExtracted_CricHeroes
app.get('/api/history', async (req, res) => {
    try {
        const workspace = new GoogleWorkspaceManager();
        const rows = await workspace.sheets.spreadsheets.values.get({
            spreadsheetId: config.MASTER_SHEET_ID,
            range: `${config.MASTER_LOG_SHEET}!A:D`,
        });
        const values = rows.data.values || [];
        const history = values.map(row => ({
            leagueName: row[0] || '',
            teamUrl: row[1] || '',
            timestamp: row[2] || '',
            playerCount: row[3] || ''
        }));
        res.json({ success: true, history });
    } catch (e) {
        res.json({ success: false, error: e.message });
    }
});

// Run scrape for specific team(s)
app.post('/api/run', async (req, res) => {
    if (isRunning) {
        return res.json({ success: false, error: 'A job is already running.' });
    }

    const { teamUrl, targetId, leagueName, forceRedo } = req.body;
    if (!teamUrl || !targetId) {
        return res.json({ success: false, error: 'Missing teamUrl or targetId.' });
    }

    res.json({ success: true, message: 'Job started.' });

    // Run async in background
    isRunning = true;
    console.log = patchedLog;
    console.warn = patchedWarn;
    console.error = patchedError;

    broadcast('status', { running: true, job: leagueName });

    const scraper = new CricHeroesScraper();
    const workspace = new GoogleWorkspaceManager();

    try {
        await scraper.init();
        patchedLog(`--- Starting: ${leagueName} (${teamUrl}) ---`);
        const result = await scraper.scrapeTeamMembers(teamUrl, targetId, forceRedo);
        if (result && result.total > 0) {
            // Note: Batch sync happened inside scraper. 
            // We just log the completion and notify UI.
            await workspace.logExtractionComplete(leagueName, teamUrl, result.total);
            broadcast('done', { leagueName, playerCount: result.total });
        } else {
            patchedWarn(`No players found for ${teamUrl}`);
            broadcast('done', { leagueName, playerCount: 0 });
        }
    } catch (e) {
        patchedError(`Job failed: ${e.message}`);
        broadcast('error', { message: e.message });
    } finally {
        await scraper.close();
        isRunning = false;
        console.log = originalLog;
        console.warn = originalWarn;
        console.error = originalError;
        broadcast('status', { running: false });
    }
});

// Get data from a specific target spreadsheet
app.get('/api/data/:spreadsheetId', async (req, res) => {
    try {
        const { spreadsheetId } = req.params;
        const workspace = new GoogleWorkspaceManager();
        const response = await workspace.sheets.spreadsheets.values.get({
            spreadsheetId,
            range: 'CricHeroes_Players!A:K',
        });
        const rows = response.data.values || [];
        if (rows.length === 0) return res.json({ success: true, data: [] });

        const headers = rows[0];
        console.log("DEBUG: HEADERS ->", headers);
        console.log("DEBUG: FIRST ROW ->", rows[1]);
        const data = rows.slice(1).map(row => {
            const obj = {};
            headers.forEach((h, i) => {
                let key = h.toLowerCase().replace(/ /g, '_');
                if (key === 'cric_hero_name') key = 'name'; // Fix header mismatch
                obj[key] = row[i] || '';
            });
            return obj;
        });
        res.json({ success: true, data });
    } catch (e) {
        res.json({ success: false, error: e.message });
    }
});

// Run scrape for a SINGLE player
app.post('/api/scrape/player', async (req, res) => {
    if (isRunning) {
        return res.json({ success: false, error: 'A job is already running.' });
    }

    const { targetId, player } = req.body; // player = { name, profile_url, matches, runs, wickets }
    if (!targetId || !player || !player.profile_url) {
        return res.json({ success: false, error: 'Missing targetId or player details.' });
    }

    res.json({ success: true, message: `Retry started for ${player.name}` });

    isRunning = true;
    console.log = patchedLog;
    console.warn = patchedWarn;
    console.error = patchedError;

    broadcast('status', { running: true, job: `Retry: ${player.name}` });

    const scraper = new CricHeroesScraper();
    const workspace = new GoogleWorkspaceManager();

    try {
        await scraper.init();
        patchedLog(`--- Single Player Retry: ${player.name} ---`);
        const updatedPlayer = await scraper.scrapePlayerStats(player);

        patchedLog(`Updating stats for ${player.name} in Sheets...`);
        console.log("[DEBUG] Updated Player Object ->", JSON.stringify(updatedPlayer));
        await workspace.updateSinglePlayerStat(targetId, updatedPlayer);

        broadcast('done_player', { playerName: player.name, stats: updatedPlayer });
        patchedLog(`[SUCCESS] Individual update complete for ${player.name}`);
    } catch (e) {
        patchedError(`Single player job failed: ${e.message}`);
        broadcast('error', { message: e.message });
    } finally {
        await scraper.close();
        isRunning = false;
        console.log = originalLog;
        console.warn = originalWarn;
        console.error = originalError;
        broadcast('status', { running: false });
    }
});

// Run ALL teams in queue
app.post('/api/run-all', async (req, res) => {
    if (isRunning) {
        return res.json({ success: false, error: 'A job is already running.' });
    }

    res.json({ success: true, message: 'Full queue job started.' });

    isRunning = true;
    console.log = patchedLog;
    console.warn = patchedWarn;
    console.error = patchedError;

    broadcast('status', { running: true, job: 'All Teams' });

    const scraper = new CricHeroesScraper();
    const workspace = new GoogleWorkspaceManager();

    try {
        await scraper.init();
        const rows = await workspace.getMasterQueue();

        for (const row of rows) {
            const leagueName = row[0] || 'Unknown'; // Column A
            const targetId = row[2]; // Column C
            const teamUrl = row[3]; // Column D

            if (!teamUrl || !targetId) continue;

            broadcast('status', { running: true, job: leagueName });
            patchedLog(`--- Starting: ${leagueName} ---`);

            try {
                const result = await scraper.scrapeTeamMembers(teamUrl, targetId);
                if (result && result.total > 0) {
                    await workspace.logExtractionComplete(leagueName, teamUrl, result.total);
                    broadcast('done', { leagueName, playerCount: result.total });
                }
            } catch (e) {
                patchedError(`Error on ${leagueName}: ${e.message}`);
            }
        }
    } catch (e) {
        patchedError(`Queue job failed: ${e.message}`);
    } finally {
        await scraper.close();
        isRunning = false;
        console.log = originalLog;
        console.warn = originalWarn;
        console.error = originalError;
        broadcast('status', { running: false });
    }
});

// Launch manual login browser
app.post('/api/login', (req, res) => {
    if (isRunning || isLoginActive) {
        return res.json({ success: false, error: 'A job or login session is already active.' });
    }

    res.json({ success: true, message: 'Launching login window...' });

    isLoginActive = true;
    broadcast('status', { loginActive: true });
    patchedLog('--- Manual Login Started ---');

    const loginProcess = spawn('node', ['login.js']);

    loginProcess.stdout.on('data', (data) => {
        const text = data.toString().trim();
        if (text) patchedLog(text);
    });

    loginProcess.stderr.on('data', (data) => {
        patchedError(`[LOGIN ERR] ${data.toString()}`);
    });

    loginProcess.on('close', (code) => {
        isLoginActive = false;
        patchedLog(`--- Manual Login Finished (Exit Code: ${code}) ---`);
        broadcast('status', { loginActive: false });
    });
});

app.listen(PORT, () => {
    originalLog(`\n🏏 CricHeroes Importer Dashboard running at http://localhost:${PORT}\n`);
});
