/** Country names as OpenSky reports them → ISO 3166 alpha-2, for flag emoji. */
const ISO: Record<string, string> = {
  'United States': 'US', 'United Kingdom': 'GB', Germany: 'DE', France: 'FR', Spain: 'ES',
  Italy: 'IT', Netherlands: 'NL', 'Kingdom of the Netherlands': 'NL', Belgium: 'BE',
  Switzerland: 'CH', Austria: 'AT', Ireland: 'IE', Portugal: 'PT', Sweden: 'SE', Norway: 'NO',
  Denmark: 'DK', Finland: 'FI', Iceland: 'IS', Poland: 'PL', Czechia: 'CZ', 'Czech Republic': 'CZ',
  Hungary: 'HU', Romania: 'RO', Bulgaria: 'BG', Greece: 'GR', Turkey: 'TR', Türkiye: 'TR',
  Ukraine: 'UA', 'Russian Federation': 'RU', Malta: 'MT', Luxembourg: 'LU', Croatia: 'HR',
  Serbia: 'RS', Slovakia: 'SK', Slovenia: 'SI', Lithuania: 'LT', Latvia: 'LV', Estonia: 'EE',
  Cyprus: 'CY', 'San Marino': 'SM', Canada: 'CA', Mexico: 'MX', Brazil: 'BR', Argentina: 'AR',
  Chile: 'CL', Colombia: 'CO', Peru: 'PE', Panama: 'PA', China: 'CN', Japan: 'JP',
  'Republic of Korea': 'KR', India: 'IN', Pakistan: 'PK', Thailand: 'TH', 'Viet Nam': 'VN',
  Malaysia: 'MY', Singapore: 'SG', Indonesia: 'ID', Philippines: 'PH', Taiwan: 'TW',
  Australia: 'AU', 'New Zealand': 'NZ', 'United Arab Emirates': 'AE', Qatar: 'QA',
  'Saudi Arabia': 'SA', Israel: 'IL', Egypt: 'EG', Morocco: 'MA', 'South Africa': 'ZA',
  Ethiopia: 'ET', Kenya: 'KE', Nigeria: 'NG', Kuwait: 'KW', Bahrain: 'BH', Oman: 'OM',
  Jordan: 'JO', Iran: 'IR', 'Islamic Republic of Iran': 'IR', Kazakhstan: 'KZ', Uzbekistan: 'UZ',
  Azerbaijan: 'AZ', Georgia: 'GE', Bermuda: 'BM', 'Isle of Man': 'IM', Aruba: 'AW',
  'Cayman Islands': 'KY', Bangladesh: 'BD', 'Sri Lanka': 'LK', Nepal: 'NP', Algeria: 'DZ',
  Tunisia: 'TN', Belarus: 'BY', Moldova: 'MD', 'Republic of Moldova': 'MD', Guernsey: 'GG',
};

/** Flag emoji for an ISO 3166 alpha-2 code. */
export function isoFlag(iso: string | undefined): string {
  if (!iso || !/^[A-Z]{2}$/.test(iso)) return '';
  return String.fromCodePoint(...[...iso].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

export function flagEmoji(country: string | undefined): string {
  const iso = country && ISO[country];
  if (!iso) return '';
  return String.fromCodePoint(...[...iso].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
