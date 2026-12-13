import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const [propsPath, outPath] = process.argv.slice(2);
  if (!propsPath || !outPath) {
    console.error('Usage: node render-video.mjs <props.json> <output.mp4>');
    process.exit(1);
  }

  const inputProps = JSON.parse(fs.readFileSync(propsPath, 'utf-8'));
  const entryPoint = path.resolve(__dirname, '../src/remotion/index.ts');

  console.log('[Remotion] Bundling composition...');
  const bundleLocation = await bundle({
    entryPoint,
  });

  console.log('[Remotion] Selecting DynamicUserVideo...');
  const composition = await selectComposition({
    serveUrl: bundleLocation,
    id: 'DynamicUserVideo',
    inputProps,
  });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  console.log(`[Remotion] Rendering ${composition.durationInFrames} frames to ${outPath}...`);
  await renderMedia({
    composition,
    serveUrl: bundleLocation,
    codec: 'h264',
    outputLocation: outPath,
    inputProps,
  });

  console.log('[Remotion] Render complete:', outPath);
}

main().catch((err) => {
  console.error('[Remotion] Render error:', err);
  process.exit(1);
});
