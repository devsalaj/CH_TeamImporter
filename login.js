const puppeteer = require('puppeteer'); // Use standard puppeteer to avoid flag bloat
const path = require('path');
const config = require('./config');

async function runLogin() {
    console.log("🏏 CricHeroes Importer - Manual Login Setup");
    console.log("------------------------------------------");
    console.log("Launching browser...");

    const userDataDir = path.join(__dirname, 'chrome-data');

    // --- Added: Cleanup stale lockfiles if they exist ---
    const fs = require('fs');
    const lockFiles = ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'lockfile'];
    lockFiles.forEach(file => {
        const lockPath = path.join(userDataDir, file);
        try {
            fs.rmSync(lockPath, { force: true });
        } catch (e) {
            // Ignore errors
        }
    });

    let browser;
    try {
        browser = await puppeteer.launch({
            headless: false,
            executablePath: config.CHROME_EXECUTABLE,
            userDataDir: userDataDir,
            args: [
                '--start-maximized',
                '--disable-features=IsolateOrigins,site-per-process'
            ],
            defaultViewport: null // Use browser default
        });
    } catch (e) {
        console.error("Failed to launch browser:", e.message);
        process.exit(1);
    }

    // Get the initial page or create a new one
    const pages = await browser.pages();
    const page = pages.length > 0 ? pages[0] : await browser.newPage();

    // Legacy Stealth Masking
    await page.evaluateOnNewDocument(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => false });
    });

    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36');

    console.log("\n🌐 Navigating to CricHeroes with Legacy Stealth...");

    // Random delay before navigation
    await new Promise(r => setTimeout(r, 2000 + Math.random() * 2000));

    await page.goto('https://cricheroes.com/', { waitUntil: 'networkidle2', timeout: 90000 });

    // Wait for settling
    await new Promise(r => setTimeout(r, 5000));

    console.log("\n========================================================");
    console.log("👉 DIRECT SYSTEM PROFILE SYNC:");
    console.log("This window is using your REAL Chrome browser profile.");
    console.log("If you are already logged in to CricHeroes, you'll see");
    console.log("your feed immediately.");
    console.log("");
    console.log("1. Solve the 'Verify you are human' checkbox if visible.");
    console.log("2. IMPORTANT: Once solved, CLOSE this browser window.");
    console.log("========================================================\n");
    console.log("Waiting for you to close the browser...");

    // Wait for the browser to be closed by the user
    await new Promise(resolve => {
        browser.on('disconnected', resolve);
    });

    console.log("✅ Session Sync Complete!");
    console.log("\n⚠️ IMPORTANT ⚠️");
    console.log("To run the scraper from the dashboard/terminal:");
    console.log("1. You MUST close ALL real Chrome windows on your PC.");
    console.log("2. Then run the scraper.");
}

runLogin().catch(console.error);
