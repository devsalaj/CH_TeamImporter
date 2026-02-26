#!/bin/bash
# Auto-sync script for GitHub backup

echo "Starting GitHub auto-sync..."

# 1. Check if git is initialized
if [ ! -d .git ]; then
  echo "Error: Git is not initialized in this directory."
  exit 1
fi

# 2. Check if remote 'origin' is configured
REMOTE_URL=$(git remote get-url origin 2>/dev/null)
if [ -z "$REMOTE_URL" ]; then
  echo "Error: Remote 'origin' is not configured. Please add it with:"
  echo "  git remote add origin <your-repo-url>"
  exit 1
fi

# 3. Check for changes
if [[ -z $(git status -s) ]]; then
  echo "No changes to sync. Everything is up to date."
  exit 0
fi

# 4. Sync
git add .
TIMESTAMP=$(date +"%Y-%m-%d %H:%M:%S")
git commit -m "Auto-backup: $TIMESTAMP"

CURRENT_BRANCH=$(git branch --show-current)
echo "Pushing changes to GitHub ($REMOTE_URL) on branch $CURRENT_BRANCH..."
git push origin "$CURRENT_BRANCH"

if [ $? -eq 0 ]; then
  echo "Successfully synced to GitHub!"
else
  echo "Error: Failed to push to GitHub. Please check your connection and authentication."
  exit 1
fi
