export type RestrictedLicenseCode = 'kogl2' | 'kogl3' | 'kogl4' | 'reserved' | 'text-notice';

export interface RestrictedLicenseInfo {
  code: RestrictedLicenseCode;
  shortLabel: string;
  label: string;
  reason: string;
  colorClass: string;
}

const LICENSE_META: Record<Exclude<RestrictedLicenseCode, 'text-notice'>, RestrictedLicenseInfo> = {
  kogl2: {
    code: 'kogl2',
    shortLabel: '상업이용 금지',
    label: '상업이용 금지 (공공누리 제2유형)',
    reason: '상업이용 금지(공공누리 제2유형) 조건이 포함된 자료는 기사 작성이 차단됩니다.',
    colorClass: 'text-amber-700',
  },
  kogl3: {
    code: 'kogl3',
    shortLabel: '변경 금지',
    label: '변경 금지 (공공누리 제3유형)',
    reason: '변경 금지(공공누리 제3유형) 조건이 포함된 자료는 기사 작성이 차단됩니다.',
    colorClass: 'text-red-600',
  },
  kogl4: {
    code: 'kogl4',
    shortLabel: '상업이용·변경 금지',
    label: '상업이용·변경 금지 (공공누리 제4유형)',
    reason: '상업이용·변경 금지(공공누리 제4유형) 조건이 포함된 자료는 기사 작성이 차단됩니다.',
    colorClass: 'text-red-600',
  },
  reserved: {
    code: 'reserved',
    shortLabel: '무단이용 금지',
    label: '무단이용 금지 (저작권 보호)',
    reason: '무단이용 금지(저작권 보호) 자료는 기사 작성이 차단됩니다.',
    colorClass: 'text-red-600',
  },
};

export function getRestrictedLicenseByCode(license?: string): RestrictedLicenseInfo | null {
  const clean = String(license ?? '').trim().toLowerCase();
  if (!clean) return null;

  if (clean === 'kogl2' || clean === 'type2' || clean === 'no_commercial') {
    return LICENSE_META.kogl2;
  }
  if (clean === 'kogl3' || clean === 'type3' || clean === 'no_modify') {
    return LICENSE_META.kogl3;
  }
  if (clean === 'kogl4' || clean === 'type4') {
    return LICENSE_META.kogl4;
  }
  if (clean === 'reserved' || clean === 'copyright') {
    return LICENSE_META.reserved;
  }
  return null;
}

export function detectRestrictedLicenseInText(text?: string): RestrictedLicenseInfo | null {
  const clean = String(text ?? '').trim();
  if (!clean) return null;

  if (
    /공공누리\s*(?:제\s*)?4\s*유형/i.test(clean) ||
    /KOGL\s*(?:TYPE\s*)?4\b/i.test(clean) ||
    /상업적?\s*이용\s*[·・,/]\s*변경\s*금지/.test(clean) ||
    /상업이용\s*금지[^.\n]{0,20}변경\s*금지/.test(clean)
  ) {
    return LICENSE_META.kogl4;
  }

  if (
    /공공누리\s*(?:제\s*)?2\s*유형/i.test(clean) ||
    /KOGL\s*(?:TYPE\s*)?2\b/i.test(clean) ||
    /상업적?\s*이용\s*금지/.test(clean) ||
    /영리\s*목적\s*(?:으로\s*)?이용\s*금지/.test(clean)
  ) {
    return LICENSE_META.kogl2;
  }

  if (
    /공공누리\s*(?:제\s*)?3\s*유형/i.test(clean) ||
    /KOGL\s*(?:TYPE\s*)?3\b/i.test(clean) ||
    /출처\s*표시\s*[·・,/]\s*변경\s*금지/.test(clean) ||
    /(?:공공저작물|저작물|원본|내용)\s*변경\s*금지/.test(clean) ||
    /변경\s*금지\s*\(공공누리/.test(clean) ||
    /(?:사전\s*동의|허락)\s*없이[^.\n]{0,15}변경\s*금지/.test(clean) ||
    /변경금지/.test(clean)
  ) {
    return LICENSE_META.kogl3;
  }

  if (
    /무단\s*이용\s*금지/.test(clean) ||
    /무단\s*전재\s*(?:및|·)?\s*재?배포\s*금지/.test(clean) ||
    /무단\s*복제\s*(?:및|·)?\s*배포\s*금지/.test(clean)
  ) {
    return LICENSE_META.reserved;
  }

  return null;
}

export function getRestrictedLicenseInfo(
  license?: string,
  text?: string,
): RestrictedLicenseInfo | null {
  return getRestrictedLicenseByCode(license) ?? detectRestrictedLicenseInText(text);
}

export function isRestrictedLicense(license?: string, text?: string): boolean {
  return getRestrictedLicenseInfo(license, text) !== null;
}
