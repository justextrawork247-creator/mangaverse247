# Mangaverse 247

A responsive Mahabharata manga reader.

## Current release structure
- 18 Parva volumes are listed.
- Volume 1 (Adi Parva) is open; Volumes 2–18 remain locked.
- Subvolume 1.1 is open; other Subvolume 1.x entries remain locked.
- The reader loads the original ten JPG pages from `subvolume-1-1-pages.zip` and then shows a Coming Soon page.

## Add the manga pages
When ready, upload the ZIP archive to the repository root and name it exactly:

`subvolume-1-1-pages.zip`

The archive must contain these ten files at its top level:
`page-01.jpg` through `page-10.jpg`.

Do not rename or reorder the page files. The reader checks for ten pages.

## Publish with GitHub Pages
1. Open the repository **Settings**.
2. Open **Pages** under **Code and automation**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select branch **main** and folder **/(root)**, then save.
5. Wait for GitHub Pages to finish deploying.

The expected site address is https://justextrawork247-creator.github.io/mangaverse247/
