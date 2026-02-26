#!/bin/bash
# Auto-sync script for GitHub backup

echo "Starting GitHub auto-sync..."

# Check if there are any changes
if [[ -z $(git status -s) ]]; then
  echo "No changes to sync. Everything is up to date."
  exit 0
fi

# Stage all changes
git add .

# Create a commit with the current timestamp
TIMESTAMP=$(date +"%Y-%m-%d %H:%M:%S")
git commit -m "Auto-backup: $TIMESTAMP"

# Push to the main branch
echo "Pushing changes to GitHub..."
git push origin main

if [ $? -eq 0 ]; then
  echo "Successfully synced to GitHub!"
else
  echo "Error: Failed to push to GitHub. Please check your connection and authentication."
  exit 1
fi
