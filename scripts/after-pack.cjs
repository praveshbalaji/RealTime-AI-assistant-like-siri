const fs = require('node:fs');
const path = require('node:path');

/**
 * electron-builder filters out nested `node_modules` even inside `extraResources`.
 * Copy Next.js standalone's pre-traced runtime `node_modules` directly into the
 * packaged `resources/standalone/node_modules` folder so `Minnie.exe` works anywhere.
 */
module.exports = async function afterPack(context) {
  const root = context.packager.projectDir;
  const srcModules = path.join(root, '.next', 'standalone', 'node_modules');
  const destModules = path.join(context.appOutDir, 'resources', 'standalone', 'node_modules');
  if (fs.existsSync(srcModules)) {
    fs.cpSync(srcModules, destModules, { recursive: true, force: true });
    console.log('Copied standalone runtime node_modules to', destModules);
  }
};
