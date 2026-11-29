/**
 * @jest-environment node
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

// Seeded `imageUrl` values from the products table seed in infra/dynamodb.tf (product_1..product_4).
const SEEDED_IMAGE_URLS = [
  '/images/sku-001.webp',
  '/images/sku-002.webp',
  '/images/sku-003.webp',
  '/images/sku-004.webp',
];
// Same limit as scripts/generate-images.ts (requirement 4.3).
const MAX_BYTES = 150_000;

const imagesDir = path.resolve(__dirname, '..', '..', 'public', 'images');

function listWebpFiles(): string[] {
  return readdirSync(imagesDir)
    .filter((name) => name.endsWith('.webp'))
    .sort();
}

describe('committed product images', () => {
  it('has exactly one WebP file for each seeded imageUrl', () => {
    const expected = SEEDED_IMAGE_URLS.map((url) => path.posix.basename(url)).sort();

    expect(listWebpFiles()).toEqual(expected);
  });

  it.each(SEEDED_IMAGE_URLS)('keeps %s under 150 KB', (imageUrl) => {
    const filePath = path.join(imagesDir, path.posix.basename(imageUrl));

    expect(statSync(filePath).size).toBeLessThan(MAX_BYTES);
  });

  it.each(SEEDED_IMAGE_URLS)('stores %s as a WebP container', (imageUrl) => {
    const header = readFileSync(path.join(imagesDir, path.posix.basename(imageUrl))).subarray(
      0,
      12,
    );

    expect(header.toString('ascii', 0, 4)).toBe('RIFF');
    expect(header.toString('ascii', 8, 12)).toBe('WEBP');
  });
});
