param(
  [Parameter(Mandatory = $true)]
  [string] $RepoUrl,

  [string] $Branch = "main"
)

$ErrorActionPreference = "Stop"

# Create the empty repository on GitHub first, then run:
#   .\scripts\push_to_github.ps1 -RepoUrl "https://github.com/<you>/<repo>.git"
git remote remove origin 2>$null
git remote add origin $RepoUrl
git branch -M $Branch
git push -u origin $Branch
