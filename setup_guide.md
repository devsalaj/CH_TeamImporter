# Google Cloud API Setup Guide

Follow these steps to enable the Google Sheets and Drive APIs and create the credentials required for the automation script.

## 1. Create a Google Cloud Project
1.  Go to the [Google Cloud Console](https://console.cloud.google.com/).
2.  Click the project dropdown in the top left and select **New Project**.
3.  Name it `CricHeroes-Importer` and click **Create**.

## 2. Enable APIs
1.  In the Sidebar, go to **APIs & Services** > **Library**.
2.  Search for **Google Sheets API** and click **Enable**.
3.  Go back to the Library, search for **Google Drive API**, and click **Enable**.

## 3. Create a Service Account
1.  Go to **APIs & Services** > **Credentials**.
2.  Click **+ CREATE CREDENTIALS** and select **Service Account**.
3.  **Details**: Name it `workspace-automation`, then click **Create and Continue**.
4.  **Roles**: (Optional) You can leave this blank or select `Editor`. Click **Continue** and then **Done**.

## 4. Generate JSON Key
1.  In the Credentials list, click on the **Email** of the service account you just created.
2.  Go to the **Keys** tab.
3.  Click **ADD KEY** > **Create new key**.
4.  Select **JSON** and click **Create**.
5.  A `.json` file will download. **Rename it** to `service-account.json`.
6.  Move this file to your `CricHeroes_TeamImporter` project folder.

## 5. Share Files with the Service Account
> [!IMPORTANT]
> The automation script acts as the Service Account user. It cannot "see" your files unless you share them with its email address.

1.  Copy the **Service Account Email** (e.g., `workspace-automation@...gserviceaccount.com`).
2.  **Master Sheet**: Open your Master Spreadsheet, click **Share**, paste the email, and give it **Editor** access.
3.  **Drive Folder**: Open your Drive Folder (`13Wi5VHZi5pg5RGkCBbf2JjTlzDSGm0jT`), click **Share**, paste the email, and give it **Editor** access.
4.  **Target Sheets**: Ensure any target spreadsheet IDs in your Master Sheet are also shared with this email.

## 6. Run the Scraper
Once you've done the above, open your terminal in the project folder and run:
```bash
node scraper.js
```
