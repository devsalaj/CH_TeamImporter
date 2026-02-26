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

# 3. Stage and Commit if there are changes
if [[ -n $(git status -s) ]]; then
  echo "Changes detected. Committing..."
  git add .
  TIMESTAMP=$(date +"%Y-%m-%d %H:%M:%S")
  git commit -m "Auto-backup: $TIMESTAMP"
else
  echo "No new changes to commit."
fi

# 4. Push (checks if remote is ahead/behind)
CURRENT_BRANCH=$(git branch --show-current)
echo "Checking for unpushed commits to GitHub ($REMOTE_URL) on branch $CURRENT_BRANCH..."

# Check if we need to push
UPSTREAM=$(git rev-parse --abbrev-ref --symbolic-full-name @{u} 2>/dev/null)
if [ -z "$UPSTREAM" ] || [ -n "$(git log $UPSTREAM..HEAD 2>/dev/null)" ]; then
  echo "Pushing changes..."
  git push origin "$CURRENT_BRANCH"
  if [ $? -eq 0 ]; then
    echo "Successfully synced to GitHub!"
  else
    echo "Error: Failed to push to GitHub. Please check your connection and authentication."
    exit 1
  fi
else
  echo "Everything is already synced with GitHub."
fi
