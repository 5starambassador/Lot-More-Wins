const { getDefaultConfig } = require('expo/metro-config');
const fs = require('fs');
const path = require('path');
const { FileStore } = require('metro-cache');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Like the Partner App, this app has its own install (see pnpm-workspace.yaml): everything resolves
// from its own node_modules, never the monorepo root's. Only the shared packages are read from outside.
const packagesDir = path.join(monorepoRoot, 'packages');
config.watchFolders = [packagesDir];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];

// pnpm links @lotmorewins/* as junctions to their absolute C:\ path, which Metro cannot follow
// through a mapped drive (subst L:, used for release builds). Resolve them from packages/ instead.
config.resolver.extraNodeModules = Object.fromEntries(
  fs
    .readdirSync(packagesDir)
    .filter((dir) => fs.existsSync(path.join(packagesDir, dir, 'package.json')))
    .map((dir) => [require(path.join(packagesDir, dir, 'package.json')).name, path.join(packagesDir, dir)]),
);

// Own transform cache, so expo-router's hoisted files never mix with the other Expo apps'.
config.cacheStores = [new FileStore({ root: path.join(projectRoot, 'node_modules', '.cache', 'metro') })];

module.exports = config;
