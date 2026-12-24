'use strict';
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');
const RULE_URL = 'https://www.pokemon-card.com/rules/regulation/';
const RULE_PATH = 'data/deck-building/official-regulation.html';
const EXCEPTION = 'official-legacy-reprint-exception';
const METHOD = 'official-standard-older-print-list';
const CATEGORY = {item:'goods', supporter:'support', tool:'tool', stadium:'stadium', energy:'energy'};
const EXCLUDED_PACK = /^(?:CL|CLK|CLL|CLF|CLASSIC|VS|WEB|e[1-5]?)(?:$|[-_])/i;
const ACE_TEXT = 'ACE SPECのカードは、デッキに1枚しか入れられない。';
const hash = value => createHash('sha256').update(value).digest('hex');
const printSet = row => row?.set || row?.imageSourceUrl?.match(/\/large\/([A-Za-z0-9_-]+)\//)?.[1];

function loadRules() {
  const html = fs.readFileSync(RULE_PATH, 'utf8');
  const section = html.match(/<section\b[^>]*\bid="standard"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  const list = section?.match(/過去のシリーズで使用できるカード<\/h3>([\s\S]*?)同じ効果の過去のシリーズ/)?.[1];
  if (!list?.includes('カードの内容は、最新のカードの記述を適用します。'))
    throw Error('LEGACY_STANDARD_RULE_NOT_FOUND');
  const rules = new Map();
  for (const [, label] of list.matchAll(/<li class="List_item">([^<]+)<\/li>/g)) {
    const aceSpec = label.endsWith('（ACE SPEC）');
    if (!label.startsWith('基本エネルギー（')) rules.set(label.replace(/（ACE SPEC）$/, ''), aceSpec);
  }
  if (!rules.size) throw Error('LEGACY_STANDARD_RULE_LIST_EMPTY');
  return {rules, sha256:hash(html)};
}

function verifyPrint(row, proof, html, ruleSource, registry, eligible) {
  const id = String(row.officialCardId);
  const ruleName = row.name;
  const pageUrl = 'https://www.pokemon-card.com/card-search/details.php/card/' + id;
  const exception = proof?.exceptionEvidence;
  if (!proof?.verified || proof.legality !== EXCEPTION || proof.name !== ruleName ||
      !ruleSource.rules.has(ruleName) || exception?.ruleName !== ruleName ||
      exception.rulePageUrl !== RULE_URL || exception.rulePageSha256 !== ruleSource.sha256 || exception.method !== METHOD)
    throw Error('LEGACY_STANDARD_EXCEPTION_UNVERIFIED');
  const registeredIdentity = registry?.verified === true || registry?.verificationStatus === 'OFFICIAL_ID_NAME_PRINT_MATCH' &&
    registry.detailSha256 === row.source.sha256;
  if (!registeredIdentity || !eligible || registry.name !== ruleName || eligible.name !== ruleName ||
      registry.imageSourceUrl !== row.imageSourceUrl || eligible.imageSourceUrl !== row.imageSourceUrl ||
      proof.imageSourceUrl !== row.imageSourceUrl || proof.set !== printSet(registry) || proof.pack !== printSet(registry) ||
      proof.cardNumber !== (registry.cardNumber ?? '') || proof.number !== proof.cardNumber ||
      !proof.set || EXCLUDED_PACK.test(proof.set) || /ポケモンカードゲームClassic|ポケモンカード★(?:VS|web|e)/.test(html))
    throw Error('LEGACY_PRINT_IDENTITY_MISMATCH');
  const mark = proof.markEvidence;
  const nativeLegacy = mark?.method === 'original-official-legacy-JPEG-native-resolution-sha256' &&
    mark.width === 162 && mark.height === 226 && mark.format === 'JPEG' &&
    mark.fullImageIdentityReviewed === true;
  if (!/^[a-f0-9]{64}$/.test(mark?.imageSha256 || '') || !Number.isInteger(mark.width) ||
      !Number.isInteger(mark.height) || (!nativeLegacy && (mark.width < 300 || mark.height < 400)) ||
      !row.imageSourceUrl.startsWith('https://www.pokemon-card.com/assets/images/card_images/large/') ||
      !html.includes(row.imageSourceUrl.replace('https://www.pokemon-card.com','')) ||
      proof.officialPageUrl !== pageUrl || proof.source?.url !== pageUrl ||
      proof.source?.sha256 !== row.source.sha256 || proof.source.identityName !== ruleName ||
      proof.source.identityImageUrl !== row.imageSourceUrl)
    throw Error('LEGACY_PRINT_IMAGE_OR_PAGE_UNVERIFIED');
  const aceSpec = ruleSource.rules.get(ruleName);
  if (aceSpec && !html.includes(ACE_TEXT) || proof.aceSpec !== html.includes(ACE_TEXT))
    throw Error('LEGACY_PRINT_ACE_SPEC_UNVERIFIED');
}

function deriveEffect(row, proof, currentRecords, currentClassification) {
  const id = String(row.officialCardId);
  const current = currentRecords.get(proof.exceptionEvidence.latestEffectPrintId);
  const classification = currentClassification.get(current?.officialCardId);
  if (!current?.mainPlan || current.name !== row.name || current.officialCardId === id ||
      current.source.sha256 !== proof.exceptionEvidence.latestEffectSha256 ||
      CATEGORY[current.category] !== proof.category || !['H','I','J'].includes(classification?.regulationMark) ||
      classification.source?.identityName !== current.name || classification.source.identityImageUrl !== current.imageSourceUrl ||
      proof.aceSpec !== Boolean(classification.aceSpec) || current.attacks.length || current.abilities.length)
    throw Error('LEGACY_LATEST_EFFECT_UNVERIFIED');
  const sameFamily = [...currentRecords.values()].filter(record => {
    const legal = currentClassification.get(record.officialCardId);
    return record.name === row.name && CATEGORY[record.category] === proof.category &&
      ['H','I','J'].includes(legal?.regulationMark) && Boolean(legal.aceSpec) === proof.aceSpec;
  });
  if (!sameFamily.every(record => isDeepStrictEqual(record.mainPlan, current.mainPlan)))
    throw Error('LEGACY_LATEST_EFFECT_CONFLICT');
  return {...row, category:current.category, set:proof.set, cardNumber:proof.cardNumber,
    text:current.text, facts:current.facts, rulesText:current.rulesText, aceSpec:proof.aceSpec,
    mainPlan:current.mainPlan, attacks:[], abilities:[]};
}

module.exports={loadRules,verifyPrint,deriveEffect,printSet,CATEGORY,EXCEPTION,METHOD,RULE_URL,ACE_TEXT};
