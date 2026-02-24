/**
 * Common functions and utilities (IST Timestamps, include, etc.)
 */

function doGet() {
    return HtmlService.createTemplateFromFile('index')
        .evaluate()
        .setTitle(APP_SETTINGS.TITLE)
        .addMetaTag('viewport', 'width=device-width, initial-scale=1')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Inclusion helper for HTML templates
 */
function include(filename) {
    return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Safe inclusion helper (custom rule recommended)
 */
function safeInclude(filename) {
    try {
        return include(filename);
    } catch (e) {
        return '<!-- Error including ' + filename + ': ' + e.message + ' -->';
    }
}

/**
 * Returns current timestamp in IST
 */
function getISTTimestamp() {
    return Utilities.formatDate(new Date(), "GMT+5:30", "yyyy-MM-dd HH:mm:ss");
}

/**
 * Generic API GET wrapper
 */
function apiGet(url) {
    const options = {
        method: 'get',
        muteHttpExceptions: true
    };
    return UrlFetchApp.fetch(url, options).getContentText();
}

/**
 * Generic API POST wrapper
 */
function apiPost(url, data) {
    const options = {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify(data),
        muteHttpExceptions: true
    };
    return UrlFetchApp.fetch(url, options).getContentText();
}
