import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const SCHEMA_VERSION = 1;
export const SUPPORTED_LANGUAGES = ['en', 'hi', 'ml'];
const VALID_READING_KINDS = new Set(['gospel', 'psalm', 'first', 'second']);
const ALLOWED_APK_URL_PREFIX = 'https://github.com/imthor/wnp/releases/download/';

function validateAppRelease(release) {
  assert(release && typeof release === 'object' && !Array.isArray(release), 'app-release.json must be an object.');
  assert(release.schemaVersion === SCHEMA_VERSION, `app-release.json schemaVersion must be ${SCHEMA_VERSION}.`);
  assert(typeof release.version === 'string' && release.version.trim().length > 0, 'Invalid app version.');
  assert(Number.isInteger(release.versionCode) && release.versionCode > 0, 'Invalid app versionCode.');
  assert(
    Number.isInteger(release.minSupportedVersionCode) && release.minSupportedVersionCode > 0,
    'Invalid minSupportedVersionCode.',
  );
  assert(typeof release.publishedAt === 'string' && !Number.isNaN(Date.parse(release.publishedAt)), 'Invalid publishedAt.');
  assert(
    typeof release.apkUrl === 'string' && release.apkUrl.startsWith(ALLOWED_APK_URL_PREFIX),
    `apkUrl must start with ${ALLOWED_APK_URL_PREFIX}`,
  );
  assert(typeof release.sizeBytes === 'number' && Number.isFinite(release.sizeBytes) && release.sizeBytes > 0, 'Invalid sizeBytes.');
  assert(typeof release.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(release.sha256), 'Invalid app APK sha256.');
  assert(
    Array.isArray(release.releaseNotes) && release.releaseNotes.every((n) => typeof n === 'string'),
    'releaseNotes must be an array of strings.',
  );
  let changelog;
  if (release.changelog !== undefined) {
    assert(Array.isArray(release.changelog), 'changelog must be an array.');
    changelog = release.changelog.map((entry, idx) => {
      assert(entry && typeof entry === 'object' && !Array.isArray(entry), `changelog[${idx}] must be an object.`);
      assert(typeof entry.version === 'string' && entry.version.trim().length > 0, `Invalid changelog[${idx}].version.`);
      assert(Number.isInteger(entry.versionCode) && entry.versionCode > 0, `Invalid changelog[${idx}].versionCode.`);
      assert(
        Array.isArray(entry.notes) && entry.notes.every((n) => typeof n === 'string'),
        `Invalid changelog[${idx}].notes.`,
      );
      return {
        version: entry.version.trim(),
        versionCode: entry.versionCode,
        notes: entry.notes.map((n) => n.trim()).filter(Boolean),
      };
    });
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    version: release.version.trim(),
    versionCode: release.versionCode,
    minSupportedVersionCode: release.minSupportedVersionCode,
    publishedAt: release.publishedAt,
    apkUrl: release.apkUrl,
    sizeBytes: release.sizeBytes,
    sha256: release.sha256.toLowerCase(),
    releaseNotes: release.releaseNotes.map((n) => n.trim()).filter(Boolean),
    ...(changelog ? { changelog } : {}),
  };
}

function validateDevotional(day, index, label = '') {
  const prefix = label ? `[${label}] ` : '';
  assert(day && typeof day === 'object' && !Array.isArray(day), `${prefix}Entry #${index} must be an object.`);
  assert(typeof day.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day.date), `${prefix}Invalid date at #${index}: ${day.date}`);
  assert(typeof day.title === 'string' && day.title.trim().length > 0, `${prefix}Missing title for ${day.date}`);
  assert(
    typeof day.sourceUrl === 'string' && day.sourceUrl.startsWith('https://'),
    `${prefix}sourceUrl must start with https:// for ${day.date}`,
  );
  if (day.translation !== undefined) {
    assert(typeof day.translation === 'string' && day.translation.trim().length > 0, `${prefix}Invalid translation for ${day.date}`);
  }
  assert(
    Array.isArray(day.reflection) &&
      day.reflection.length > 0 &&
      day.reflection.every((p) => typeof p === 'string' && p.trim().length > 0),
    `${prefix}Invalid reflection paragraphs for ${day.date}`,
  );
  assert(typeof day.question === 'string' && day.question.trim().length > 0, `${prefix}Missing question for ${day.date}`);
  assert(typeof day.prayer === 'string' && day.prayer.trim().length > 0, `${prefix}Missing prayer for ${day.date}`);
  if (day.aboutToday !== undefined) {
    assert(
      Array.isArray(day.aboutToday) &&
        day.aboutToday.length > 0 &&
        day.aboutToday.every((p) => typeof p === 'string' && p.trim().length > 0),
      `${prefix}Invalid aboutToday paragraphs for ${day.date}`,
    );
  }
  if (day.aboutTodayPreview !== undefined) {
    assert(
      typeof day.aboutTodayPreview === 'string' && day.aboutTodayPreview.trim().length > 0,
      `${prefix}Invalid aboutTodayPreview for ${day.date}`,
    );
  }
  assert(Array.isArray(day.readings), `${prefix}readings must be an array for ${day.date}`);
  for (const reading of day.readings) {
    assert(
      reading && typeof reading === 'object' && VALID_READING_KINDS.has(reading.kind),
      `${prefix}Invalid reading kind in ${day.date}: ${reading?.kind}`,
    );
    if (reading.verses !== undefined) {
      assert(Array.isArray(reading.verses), `${prefix}verses must be an array in ${day.date}`);
      for (const verse of reading.verses) {
        assert(
          verse &&
            typeof verse === 'object' &&
            typeof verse.chapter === 'number' &&
            typeof verse.verse === 'number' &&
            typeof verse.body === 'string' &&
            verse.body.trim().length > 0,
          `${prefix}Invalid verse object in ${day.date}`,
        );
      }
    }
  }
}

function loadDevotionals(inputPath) {
  const stats = statSync(inputPath);
  if (stats.isDirectory()) {
    const dirUrl = inputPath.href.endsWith('/') ? inputPath : new URL(`${inputPath.href}/`);
    const files = readdirSync(dirUrl)
      .filter((name) => name.endsWith('.json'))
      .sort();
    assert(files.length > 0, `No monthly JSON files found in ${dirUrl.pathname}`);
    const days = [];
    for (const file of files) {
      const monthMatch = /^(\d{4}-\d{2})\.json$/.exec(file);
      assert(monthMatch, `Unexpected filename in months directory: ${file} (expected YYYY-MM.json)`);
      const expectedMonth = monthMatch[1];
      const monthDays = JSON.parse(readFileSync(new URL(file, dirUrl), 'utf8'));
      assert(Array.isArray(monthDays) && monthDays.length > 0, `Expected non-empty array in ${file}`);
      for (const day of monthDays) {
        assert(
          typeof day?.date === 'string' && day.date.startsWith(`${expectedMonth}-`),
          `Entry ${day?.date} in ${file} does not match month ${expectedMonth}`,
        );
        days.push(day);
      }
    }
    return days;
  }
  const days = JSON.parse(readFileSync(inputPath, 'utf8'));
  assert(Array.isArray(days) && days.length > 0, 'Expected a non-empty array of devotionals.');
  return days;
}

function emitLanguagePacks(days, targetDir, language, generatedAt) {
  const byMonth = new Map();
  const seenDates = new Set();
  for (let i = 0; i < days.length; i += 1) {
    const day = days[i];
    validateDevotional(day, i, language);
    assert(!seenDates.has(day.date), `[${language}] Duplicate devotional date: ${day.date}`);
    seenDates.add(day.date);
    const month = day.date.slice(0, 7);
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month).push(day);
  }

  const monthsDir = new URL('months/', targetDir);
  mkdirSync(monthsDir, { recursive: true });

  const sortedMonths = [...byMonth.keys()].sort();
  const sortedDates = [...seenDates].sort();
  const manifestMonths = {};

  for (const month of sortedMonths) {
    const monthDays = byMonth.get(month).sort((a, b) => a.date.localeCompare(b.date));
    const canonicalDays = JSON.stringify(monthDays);
    const revision = createHash('sha256').update(canonicalDays).digest('hex').slice(0, 12);
    const pack = {
      schemaVersion: SCHEMA_VERSION,
      ...(language ? { language } : {}),
      month,
      revision,
      days: monthDays,
    };
    const body = `${JSON.stringify(pack)}\n`;
    const sha256 = createHash('sha256').update(body).digest('hex');
    const relativePath = `months/${month}.json`;

    writeFileSync(new URL(`${month}.json`, monthsDir), body);
    manifestMonths[month] = {
      path: relativePath,
      revision,
      sha256,
      dayCount: monthDays.length,
      firstDate: monthDays[0].date,
      lastDate: monthDays[monthDays.length - 1].date,
    };
  }

  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    ...(language ? { language } : {}),
    generatedAt,
    firstDate: sortedDates[0],
    lastDate: sortedDates[sortedDates.length - 1],
    months: manifestMonths,
  };

  writeFileSync(new URL('manifest.json', targetDir), `${JSON.stringify(manifest, null, 2)}\n`);

  return {
    monthCount: sortedMonths.length,
    dayCount: days.length,
    firstDate: sortedDates[0],
    lastDate: sortedDates[sortedDates.length - 1],
  };
}

export function buildContentPacks(
  inputPath = new URL('../content/months/', import.meta.url),
  outputDir = new URL('../dist', import.meta.url),
) {
  const generatedAt = new Date().toISOString();
  const englishDays = loadDevotionals(inputPath);

  const v1Dir = new URL('v1/', outputDir.href.endsWith('/') ? outputDir : `${outputDir.href}/`);
  rmSync(v1Dir, { recursive: true, force: true });
  mkdirSync(v1Dir, { recursive: true });

  // Backward-compatible root v1/ endpoints (English)
  const rootSummary = emitLanguagePacks(englishDays, v1Dir, undefined, generatedAt);

  // Language-scoped endpoints: v1/en/, v1/hi/, v1/ml/
  const languagesIndex = {};
  const enSummary = emitLanguagePacks(englishDays, new URL('en/', v1Dir), 'en', generatedAt);
  languagesIndex.en = {
    manifestPath: 'en/manifest.json',
    ...enSummary,
  };

  for (const lang of SUPPORTED_LANGUAGES) {
    if (lang === 'en') continue;
    const langMonthsDir = new URL(`../content/${lang}/months/`, import.meta.url);
    if (!existsSync(langMonthsDir)) continue;
    const jsonFiles = readdirSync(langMonthsDir).filter((name) => name.endsWith('.json'));
    if (jsonFiles.length === 0) continue;
    const langDays = loadDevotionals(langMonthsDir);
    const summary = emitLanguagePacks(langDays, new URL(`${lang}/`, v1Dir), lang, generatedAt);
    languagesIndex[lang] = {
      manifestPath: `${lang}/manifest.json`,
      ...summary,
    };
  }

  writeFileSync(
    new URL('languages.json', v1Dir),
    `${JSON.stringify({ schemaVersion: SCHEMA_VERSION, generatedAt, languages: languagesIndex }, null, 2)}\n`,
  );

  const appReleasePath = new URL('../content/app-release.json', import.meta.url);
  let appRelease = null;
  if (existsSync(appReleasePath)) {
    appRelease = validateAppRelease(JSON.parse(readFileSync(appReleasePath, 'utf8')));
    writeFileSync(new URL('app.json', v1Dir), `${JSON.stringify(appRelease, null, 2)}\n`);
  }

  const siteTemplatePath = new URL('../site/index.html', import.meta.url);
  if (existsSync(siteTemplatePath)) {
    const outRoot = outputDir.href.endsWith('/') ? outputDir : new URL(`${outputDir.href}/`);
    const apkUrl = appRelease?.apkUrl ?? 'https://github.com/imthor/wnp/releases/latest';
    const versionLabel = appRelease
      ? `v${appRelease.version} · Android APK · ${(appRelease.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
      : 'Android APK';
    const html = readFileSync(siteTemplatePath, 'utf8')
      .replaceAll('__APK_URL__', apkUrl)
      .replaceAll('__VERSION_LABEL__', versionLabel);
    writeFileSync(new URL('index.html', outRoot), html);

    const guideTemplatePath = new URL('../site/guide/index.html', import.meta.url);
    if (existsSync(guideTemplatePath)) {
      const guideOutDir = new URL('guide/', outRoot);
      mkdirSync(guideOutDir, { recursive: true });
      const guideHtml = readFileSync(guideTemplatePath, 'utf8')
        .replaceAll('__APK_URL__', apkUrl)
        .replaceAll('__VERSION_LABEL__', versionLabel);
      writeFileSync(new URL('index.html', guideOutDir), guideHtml);
    }

    for (const asset of ['icon.png', 'og.png']) {
      const assetPath = new URL(`../site/${asset}`, import.meta.url);
      if (existsSync(assetPath)) {
        copyFileSync(assetPath, new URL(asset, outRoot));
      }
    }
  }

  return {
    monthCount: rootSummary.monthCount,
    dayCount: rootSummary.dayCount,
    languages: languagesIndex,
    outDir: v1Dir,
  };
}

const isCli = process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname;
if (isCli) {
  const inputArg = process.argv[2] ? new URL(`file://${resolve(process.argv[2])}`) : undefined;
  const outputArg = process.argv[3] ? new URL(`file://${resolve(process.argv[3])}/`) : undefined;
  const result = buildContentPacks(inputArg, outputArg);
  const langSummary = Object.entries(result.languages)
    .map(([lang, info]) => `${lang}: ${info.monthCount}m/${info.dayCount}d`)
    .join(', ');
  console.log(`Built content packs (${langSummary}) in ${result.outDir.pathname}`);
}
