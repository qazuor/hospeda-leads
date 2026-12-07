import { Config } from '@remotion/cli/config';
import { assetPaths } from './config/asset-paths.js';

Config.setPublicDir(assetPaths().publicDir);
Config.setVideoImageFormat('jpeg');

// Source files import siblings with .js (NodeNext); let webpack resolve them to the .ts/.tsx sources.
Config.overrideWebpackConfig((current) => ({ ...current, resolve: { ...current.resolve, extensionAlias: { '.js': ['.ts', '.tsx', '.js'] } } }));
