# NPTEL PDSA Python Mastery (Public Static Edition)

This is the **100% static website version** prepared for **GitHub Pages** so you can publish it online for free and share it with friends.

## Key Differences from the Local Laptop Version
- **No Python backend or database file:** Uses pure HTML, CSS, JavaScript, and JSON (`data/week1.json`–`data/week8.json`).
- **Private per-visitor progress:** Every visitor's XP, quiz scores, completed classes, mock exams, and mistake notebook are saved separately inside **their own browser's `localStorage`**.
- **Safe for public hosting:** Server-side Python code execution is disabled. The **Python Templates** tab lets visitors view, edit, and copy PDSA code snippets to run in their own local Python environment.

## How to Publish on GitHub Pages (Later, When Ready)
1. Create a new public repository on GitHub (for example, `nptel-pdsa-quiz`).
2. Upload all files inside this folder (`index.html`, `styles.css`, `app.js`, `manifest.json`, `icon.svg`, `.nojekyll`, `README.md`, and the `data/` folder) to the repository root.
3. In GitHub, open **Settings → Pages**.
4. Under **Source**, choose **Deploy from a branch**, select **`main`** and **`/ (root)`**, and click **Save**.
5. After 1–2 minutes, GitHub will show your live public link!
