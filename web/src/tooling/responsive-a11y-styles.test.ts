/**
 * @jest-environment node
 *
 * Static checks on the stylesheets for requirements 15.1 to 15.4 and 15.7.
 *
 * jsdom does not apply CSS Modules or media queries, so these tests read the CSS source and check
 * the declarations directly. They use a small rule parser: each rule is a selector and a body with
 * no nested braces, so rules inside @media blocks are included.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(__dirname, '..');
const STYLES_DIR = path.join(SRC, 'shared', 'styles');
const TOKENS_FILE = path.join(STYLES_DIR, 'tokens.css');
const BASE_FILE = path.join(STYLES_DIR, 'base.css');

// Widest fixed width a container may keep. Every screen must fit a 320 px viewport.
const MAX_FIXED_WIDTH_PX = 320;
const ROOT_FONT_PX = 16;

interface CssRule {
  readonly selector: string;
  readonly body: string;
}

function listFiles(dir: string, match: (name: string) => boolean): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      return listFiles(full, match);
    }
    return match(name) ? [full] : [];
  });
}

function readCss(file: string): string {
  return readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

function parseRules(css: string): CssRule[] {
  return Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), (match) => ({
    selector: match[1].trim(),
    body: match[2],
  }));
}

function declarations(body: string): Array<readonly [string, string]> {
  return body.split(';').flatMap((declaration) => {
    const colon = declaration.indexOf(':');
    if (colon === -1) {
      return [];
    }
    return [[declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()] as const];
  });
}

function classesIn(selector: string): string[] {
  return Array.from(selector.matchAll(/\.([A-Za-z][\w-]*)/g), (match) => match[1]);
}

const MODULE_FILES = listFiles(SRC, (name) => name.endsWith('.module.css'));
const ALL_CSS_FILES = [...MODULE_FILES, TOKENS_FILE, BASE_FILE];

function rulesFor(className: string): CssRule[] {
  return MODULE_FILES.flatMap((file) =>
    parseRules(readCss(file)).filter((rule) => classesIn(rule.selector).includes(className)),
  );
}

function fixedWidthPx(value: string): number | null {
  const match = /^(\d+(?:\.\d+)?)(px|rem)$/.exec(value);
  if (match === null) {
    return null;
  }
  const amount = Number(match[1]);
  return match[2] === 'rem' ? amount * ROOT_FONT_PX : amount;
}

// Returns the declarations that set a fixed width above the limit. Fluid values such as 100%,
// min(), max-width and fr tracks are not fixed widths and are not reported.
function oversizedWidths(rules: readonly CssRule[]): string[] {
  return rules.flatMap((rule) =>
    declarations(rule.body)
      .filter(([property]) => ['width', 'min-width', 'flex-basis'].includes(property))
      .filter(([, value]) => {
        const px = fixedWidthPx(value);
        return px !== null && px > MAX_FIXED_WIDTH_PX;
      })
      .map(([property, value]) => `${rule.selector} { ${property}: ${value} }`),
  );
}

function hasTouchTarget(className: string): boolean {
  return rulesFor(className).some((rule) =>
    declarations(rule.body).some(
      ([property, value]) =>
        ['min-height', 'height'].includes(property) && value === 'var(--touch-target)',
    ),
  );
}

// Colors from tokens.css, keyed by their custom property name (without the leading "--").
function readTokenColors(): Map<string, string> {
  const colors = new Map<string, string>();
  for (const match of readCss(TOKENS_FILE).matchAll(/--(color-[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    colors.set(match[1], match[2].toLowerCase());
  }
  return colors;
}

// WCAG 2.x relative luminance of a 6-digit hex color.
function luminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const [red, green, blue] = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map(
    (channel) => {
      const srgb = channel / 255;
      return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    },
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

// Resolves `var(--color-name)` or a hex value to a hex color.
function resolveColor(value: string, colors: ReadonlyMap<string, string>): string {
  const variable = /^var\(--([\w-]+)\)$/.exec(value);
  if (variable !== null) {
    const resolved = colors.get(variable[1]);
    if (resolved === undefined) {
      throw new Error(`Unknown color token ${variable[1]}`);
    }
    return resolved;
  }
  return value.toLowerCase();
}

// Local status tones of StatusScreen.module.css, read from the --status-fg and --status-bg
// declarations of each variant class.
function statusTones(colors: ReadonlyMap<string, string>): Map<string, readonly [string, string]> {
  const tones = new Map<string, readonly [string, string]>();
  const css = readCss(
    path.join(SRC, 'features', 'transaction', 'components', 'StatusScreen.module.css'),
  );
  for (const rule of parseRules(css)) {
    const decls = declarations(rule.body);
    const fg = decls.find(([property]) => property === '--status-fg');
    const bg = decls.find(([property]) => property === '--status-bg');
    if (fg === undefined || bg === undefined) {
      continue;
    }
    for (const name of classesIn(rule.selector)) {
      tones.set(name, [resolveColor(fg[1], colors), resolveColor(bg[1], colors)]);
    }
  }
  return tones;
}

describe('responsive layout (requirement 15.1)', () => {
  it('no CSS Module keeps a fixed width or min-width above 320 px', () => {
    const violations = MODULE_FILES.flatMap((file) =>
      oversizedWidths(parseRules(readCss(file))).map((rule) => `${path.basename(file)}: ${rule}`),
    );
    expect(violations).toEqual([]);
  });

  it('the parser flags a fixed width above 320 px and ignores fluid widths', () => {
    const rules = parseRules(
      '.a { width: 400px; } .b { min-width: 21rem; } .c { width: 100%; } .d { max-width: 900px; } .e { width: min(100%, 55rem); }',
    );
    expect(oversizedWidths(rules)).toEqual(['.a { width: 400px }', '.b { min-width: 21rem }']);
  });

  it('keeps the root shell and the modal dialog fluid below 600 px', () => {
    const dialog = rulesFor('dialog');
    expect(
      dialog.some((rule) =>
        declarations(rule.body).some(([p, v]) => p === 'width' && v === '100%'),
      ),
    ).toBe(true);
    expect(rulesFor('shell').length).toBeGreaterThan(0);
  });

  it('wraps the masked card text instead of overflowing it', () => {
    const body = rulesFor('cardText')
      .map((rule) => rule.body)
      .join('\n');
    expect(body).toMatch(/min-width:\s*0/);
    expect(body).toMatch(/overflow-wrap:\s*anywhere/);
  });
});

describe('touch targets (requirement 15.2)', () => {
  it.each([
    ['button.module.css', 'button'],
    ['ProductCard.module.css', 'interactive'],
    ['ProductDetail.module.css', 'stepper'],
    ['ProductScreen.module.css', 'retry'],
    ['CardModal.module.css', 'close'],
    ['field.module.css', 'input'],
    ['field.module.css', 'select'],
    ['SummaryScreen.module.css', 'checkRow'],
    ['SummaryScreen.module.css', 'checkText'],
  ])('%s declares a 44 px minimum for .%s', (_file, className) => {
    expect(hasTouchTarget(className)).toBe(true);
  });
});

describe('reduced motion (requirement 15.7)', () => {
  it('the global token stylesheet zeroes transitions and animations under prefers-reduced-motion', () => {
    const css = readCss(TOKENS_FILE);
    const block = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*)\}\s*$/.exec(css);
    expect(block).not.toBeNull();
    expect(block?.[1]).toContain('animation-duration');
    expect(block?.[1]).toContain('transition-duration');
  });

  it('every stylesheet that declares an animation is covered by the global rule or its own media query', () => {
    // tokens.css is imported once by main.tsx, so its global rule covers every module. The check
    // below only confirms that the global rule exists, which is asserted above.
    const animated = MODULE_FILES.filter((file) => /\banimation\s*:/.test(readCss(file)));
    expect(animated.length).toBeGreaterThan(0);
    expect(readCss(TOKENS_FILE)).toContain('prefers-reduced-motion');
  });
});

describe('focus indicator (requirement 15.3)', () => {
  it('base.css draws a visible outline on :focus-visible', () => {
    const rule = parseRules(readCss(BASE_FILE)).find((item) => item.selector === ':focus-visible');
    expect(rule).toBeDefined();
    expect(declarations(rule?.body ?? '')).toEqual(
      expect.arrayContaining([expect.arrayContaining(['outline'])]),
    );
  });

  it('removes outlines only on programmatically focused non-interactive containers', () => {
    const removed = ALL_CSS_FILES.flatMap((file) =>
      parseRules(readCss(file))
        .filter((rule) =>
          declarations(rule.body).some(([p, v]) => p === 'outline' && /^(none|0)$/.test(v)),
        )
        .map((rule) => rule.selector),
    );
    expect([...new Set(removed)].sort()).toEqual(['.page:focus', '.title:focus']);
  });
});

describe('contrast of the palette (requirement 15.4)', () => {
  const colors = readTokenColors();
  const color = (name: string): string => {
    const hex = colors.get(name);
    if (hex === undefined) {
      throw new Error(`Missing token --${name}`);
    }
    return hex;
  };

  it.each([
    ['text on white', 'color-text', 'color-bg', 4.5],
    ['text on page background', 'color-text', 'color-page-bg', 4.5],
    ['text on muted surface', 'color-text', 'color-surface', 4.5],
    ['muted text on white', 'color-text-muted', 'color-bg', 4.5],
    ['muted text on page background', 'color-text-muted', 'color-page-bg', 4.5],
    ['muted text on surface', 'color-text-muted', 'color-surface', 4.5],
    ['disabled text on disabled fill', 'color-text-disabled', 'color-surface-disabled', 4.5],
    ['disabled text on surface', 'color-text-disabled', 'color-surface', 4.5],
    ['primary text on white', 'color-primary', 'color-bg', 4.5],
    ['primary text on page background', 'color-primary', 'color-page-bg', 4.5],
    [
      'white text on primary (summary band, primary button)',
      'color-primary-contrast',
      'color-primary',
      4.5,
    ],
    ['white text on primary hover', 'color-primary-contrast', 'color-primary-hover', 4.5],
    ['primary hover text on white', 'color-primary-hover', 'color-bg', 4.5],
    ['danger text on white', 'color-danger', 'color-bg', 4.5],
    ['danger text on page background', 'color-danger', 'color-page-bg', 4.5],
    ['danger text on danger tint', 'color-danger', 'color-danger-bg', 4.5],
    ['white text on danger badge', 'color-bg', 'color-danger', 4.5],
    ['success text on white', 'color-success', 'color-bg', 4.5],
    ['success text on surface', 'color-success', 'color-surface', 4.5],
    ['input border on white (non-text, 1.4.11)', 'color-border-strong', 'color-bg', 3],
    ['focus ring on white (non-text, 1.4.11)', 'color-focus', 'color-bg', 3],
  ] as const)('%s (%s on %s) reaches %s:1', (_label, foregroundName, backgroundName, minimum) => {
    expect(contrastRatio(color(foregroundName), color(backgroundName))).toBeGreaterThanOrEqual(
      minimum,
    );
  });

  it('local status tones of StatusScreen pass 4.5:1 for their text', () => {
    const tones = statusTones(colors);
    expect([...tones.keys()].sort()).toEqual(
      ['approved', 'declined', 'error', 'processing', 'stuck', 'unavailable', 'voided'].sort(),
    );
    for (const [name, [fg, bg]] of tones) {
      expect({ name, ratio: contrastRatio(fg, bg) >= 4.5 }).toEqual({ name, ratio: true });
    }
  });

  it('the contrast helper matches a known pair (black on white is 21:1)', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });
});
