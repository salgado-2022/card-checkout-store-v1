// Generates the product images served from web/public/images/.
//
// Run by hand with `npm run images`. It is not part of `build`, `test` or CI (requirement 4.7).
// The drawings below are original shapes made for this store. They contain no text, logos or
// brand marks. Each drawing is written to scripts/source-images/<sku>.svg, then converted to WebP
// with sharp at the path given by the seeded `imageUrl` (for example /images/sku-001.webp).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

// Keep in sync with the `imageUrl` values seeded in infra/dynamodb.tf.
const SIZE_PX = 800;
// Files at or above this size fail the run (requirement 4.3 and 4.5). The check uses 150,000
// bytes, which satisfies both the decimal and the binary reading of "150 KB".
const MAX_BYTES = 150_000;
const WEBP_QUALITY = 80;

const scriptsDir = import.meta.dirname;
const sourceDir = path.join(scriptsDir, 'source-images');
const outputDir = path.resolve(scriptsDir, '..', 'public', 'images');

interface ImageSource {
  readonly sku: string;
  readonly svg: string;
}

function canvas(background: string, content: string): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE_PX}" height="${SIZE_PX}" viewBox="0 0 800 800">`,
    `<rect width="800" height="800" fill="${background}"/>`,
    content,
    '</svg>',
  ].join('\n');
}

const headphones = canvas(
  '#F3F0EA',
  `<path d="M200 470 V380 A200 200 0 0 1 600 380 V470" fill="none" stroke="#2F3A45" stroke-width="36" stroke-linecap="round"/>
<rect x="150" y="430" width="120" height="200" rx="46" fill="#2F3A45"/>
<rect x="530" y="430" width="120" height="200" rx="46" fill="#2F3A45"/>
<rect x="172" y="462" width="76" height="136" rx="30" fill="#D9825B"/>
<rect x="552" y="462" width="76" height="136" rx="30" fill="#D9825B"/>`,
);

const keyboard = canvas(
  '#E8EEF2',
  `<rect x="90" y="250" width="620" height="300" rx="36" fill="#34495E"/>
<g fill="#F5F7FA">
<rect x="130" y="290" width="62" height="54" rx="10"/><rect x="208" y="290" width="62" height="54" rx="10"/>
<rect x="286" y="290" width="62" height="54" rx="10"/><rect x="364" y="290" width="62" height="54" rx="10"/>
<rect x="442" y="290" width="62" height="54" rx="10"/><rect x="520" y="290" width="62" height="54" rx="10"/>
<rect x="598" y="290" width="62" height="54" rx="10"/>
<rect x="130" y="362" width="62" height="54" rx="10"/><rect x="208" y="362" width="62" height="54" rx="10"/>
<rect x="286" y="362" width="62" height="54" rx="10"/><rect x="364" y="362" width="62" height="54" rx="10"/>
<rect x="442" y="362" width="62" height="54" rx="10"/><rect x="520" y="362" width="62" height="54" rx="10"/>
<rect x="598" y="362" width="62" height="54" rx="10"/>
<rect x="130" y="434" width="62" height="54" rx="10"/><rect x="208" y="434" width="62" height="54" rx="10"/>
<rect x="286" y="434" width="62" height="54" rx="10"/><rect x="364" y="434" width="62" height="54" rx="10"/>
<rect x="442" y="434" width="62" height="54" rx="10"/><rect x="520" y="434" width="62" height="54" rx="10"/>
<rect x="598" y="434" width="62" height="54" rx="10"/>
</g>
<rect x="220" y="496" width="360" height="40" rx="12" fill="#E0A458"/>`,
);

const backpack = canvas(
  '#EDF2EC',
  `<path d="M250 300 V220 A150 150 0 0 1 550 220 V300" fill="none" stroke="#3C6E47" stroke-width="40" stroke-linecap="round"/>
<rect x="190" y="280" width="420" height="440" rx="90" fill="#3C6E47"/>
<rect x="230" y="420" width="340" height="170" rx="40" fill="#4E8A5B"/>
<rect x="350" y="390" width="100" height="36" rx="18" fill="#E0A458"/>
<rect x="300" y="250" width="200" height="40" rx="20" fill="#2B4F34"/>`,
);

const bottle = canvas(
  '#EEF1F5',
  `<rect x="330" y="120" width="140" height="60" rx="16" fill="#5B6770"/>
<rect x="300" y="170" width="200" height="70" rx="20" fill="#7D8A94"/>
<rect x="270" y="230" width="260" height="470" rx="60" fill="#B7C2CB"/>
<rect x="270" y="400" width="260" height="60" fill="#D9825B"/>
<rect x="300" y="500" width="50" height="170" rx="25" fill="#FFFFFF" opacity="0.45"/>`,
);

const SOURCES: readonly ImageSource[] = [
  { sku: 'sku-001', svg: headphones },
  { sku: 'sku-002', svg: keyboard },
  { sku: 'sku-003', svg: backpack },
  { sku: 'sku-004', svg: bottle },
];

async function convert(source: ImageSource): Promise<{ name: string; bytes: number }> {
  const svgPath = path.join(sourceDir, `${source.sku}.svg`);
  const webpPath = path.join(outputDir, `${source.sku}.webp`);
  await writeFile(svgPath, `${source.svg}\n`, 'utf8');
  const info = await sharp(svgPath)
    .resize(SIZE_PX, SIZE_PX)
    .webp({ quality: WEBP_QUALITY })
    .toFile(webpPath);
  const name = path.posix.join('/images', `${source.sku}.webp`);
  console.log(`${name}  ${info.width}x${info.height}  ${info.size} bytes`);
  return { name, bytes: info.size };
}

async function main(): Promise<number> {
  await mkdir(sourceDir, { recursive: true });
  await mkdir(outputDir, { recursive: true });
  const results: { name: string; bytes: number }[] = [];
  for (const source of SOURCES) {
    results.push(await convert(source));
  }
  const oversized = results.filter((result) => result.bytes >= MAX_BYTES);
  for (const result of oversized) {
    console.error(`${result.name} is ${result.bytes} bytes; the limit is below ${MAX_BYTES} bytes`);
  }
  return oversized.length > 0 ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
