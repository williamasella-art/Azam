/**
 * Prayer time calculation for users anywhere in the world.
 *
 * Most people do not know which calculation authority or Asr madhab they follow, so the
 * default is "auto": we recommend the authority used in the country of the chosen location
 * (derived from its IANA timezone) and the Asr madhab most mosques there follow.
 */

export type CalcMethod =
  | 'kemenag' | 'jakim' | 'muis' | 'mwl' | 'isna' | 'egypt' | 'umm_al_qura' | 'karachi' | 'diyanet'
  | 'dubai' | 'qatar' | 'kuwait' | 'gulf' | 'tehran' | 'france' | 'russia' | 'morocco' | 'algeria'
  | 'tunisia' | 'jordan' | 'lisbon' | 'moonsighting' | 'jafari';
export type CalcChoice = 'auto' | CalcMethod;
export type AsrMadhab = 'standard' | 'hanafi';
export type MadhabChoice = 'auto' | AsrMadhab;

/** AlAdhan method ids. */
export const METHOD_ID: Record<CalcMethod, number> = {
  jafari: 0, karachi: 1, isna: 2, mwl: 3, umm_al_qura: 4, egypt: 5, tehran: 7, gulf: 8, kuwait: 9,
  qatar: 10, muis: 11, france: 12, diyanet: 13, russia: 14, moonsighting: 15, dubai: 16, jakim: 17,
  tunisia: 18, algeria: 19, kemenag: 20, morocco: 21, lisbon: 22, jordan: 23,
};

/** Display names: authorities keep their own (proper) names in every language. */
export const METHOD_LABEL: Record<CalcMethod, string> = {
  kemenag: 'Kemenag RI (Indonesia)', jakim: 'JAKIM (Malaysia)', muis: 'MUIS (Singapore)',
  mwl: 'Muslim World League', isna: 'ISNA (North America)', egypt: 'Egyptian General Authority',
  umm_al_qura: 'Umm al-Qura (Makkah)', karachi: 'Univ. Islamic Sciences, Karachi', diyanet: 'Diyanet (Türkiye)',
  dubai: 'Dubai (UAE)', qatar: 'Qatar', kuwait: 'Kuwait', gulf: 'Gulf Region', tehran: 'Univ. of Tehran',
  france: 'UOIF (France)', russia: 'Muslims of Russia', morocco: 'Morocco', algeria: 'Algeria', tunisia: 'Tunisia',
  jordan: 'Jordan Awqaf', lisbon: 'Lisbon (Portugal)', moonsighting: 'Moonsighting Committee', jafari: "Shia Ithna-Ashari (Ja'fari)",
};

/** Order shown in the picker: the common choices first. */
export const METHOD_ORDER: CalcMethod[] = [
  'kemenag', 'jakim', 'muis', 'mwl', 'umm_al_qura', 'isna', 'egypt', 'karachi', 'diyanet', 'dubai', 'qatar',
  'kuwait', 'gulf', 'jordan', 'morocco', 'algeria', 'tunisia', 'france', 'lisbon', 'russia', 'moonsighting', 'tehran', 'jafari',
];

const ZONE_METHOD: Record<string, CalcMethod> = {
  'Asia/Jakarta': 'kemenag', 'Asia/Pontianak': 'kemenag', 'Asia/Makassar': 'kemenag', 'Asia/Jayapura': 'kemenag',
  'Asia/Kuala_Lumpur': 'jakim', 'Asia/Kuching': 'jakim', 'Asia/Brunei': 'jakim',
  'Asia/Singapore': 'muis',
  'Asia/Riyadh': 'umm_al_qura', 'Asia/Aden': 'umm_al_qura',
  'Asia/Dubai': 'dubai', 'Asia/Qatar': 'qatar', 'Asia/Kuwait': 'kuwait', 'Asia/Bahrain': 'gulf', 'Asia/Muscat': 'gulf',
  'Africa/Cairo': 'egypt', 'Africa/Khartoum': 'egypt', 'Africa/Tripoli': 'egypt', 'Asia/Damascus': 'egypt',
  'Asia/Beirut': 'egypt', 'Asia/Baghdad': 'egypt', 'Asia/Gaza': 'egypt', 'Asia/Hebron': 'egypt',
  'Asia/Amman': 'jordan', 'Africa/Casablanca': 'morocco', 'Africa/El_Aaiun': 'morocco', 'Africa/Algiers': 'algeria', 'Africa/Tunis': 'tunisia',
  'Europe/Istanbul': 'diyanet', 'Asia/Istanbul': 'diyanet', 'Asia/Tehran': 'tehran',
  'Asia/Karachi': 'karachi', 'Asia/Kolkata': 'karachi', 'Asia/Calcutta': 'karachi', 'Asia/Dhaka': 'karachi', 'Asia/Kabul': 'karachi',
  'Europe/Paris': 'france', 'Europe/Lisbon': 'lisbon',
  'Europe/Moscow': 'russia', 'Europe/Kazan': 'russia', 'Europe/Volgograd': 'russia', 'Europe/Samara': 'russia', 'Asia/Yekaterinburg': 'russia',
};
const NORTH_AMERICA = /^(America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Regina|St_Johns|Montreal|Indiana\/.+|Kentucky\/.+|North_Dakota\/.+)|Pacific\/Honolulu|US\/.+|Canada\/.+)$/;

/** Asr is later for Hanafi. Where most mosques follow Hanafi, recommend it. */
const HANAFI_ZONES = new Set([
  'Europe/Istanbul', 'Asia/Istanbul', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Calcutta', 'Asia/Dhaka', 'Asia/Kabul',
  'Asia/Tashkent', 'Asia/Samarkand', 'Asia/Dushanbe', 'Asia/Bishkek', 'Asia/Almaty', 'Asia/Qostanay', 'Asia/Ashgabat',
  'Europe/Sarajevo', 'Europe/Skopje', 'Europe/Tirane', 'Europe/Belgrade', 'Asia/Urumqi',
]);

export function recommendedMethod(timezone?: string | null): CalcMethod {
  const zone = timezone || '';
  if (ZONE_METHOD[zone]) return ZONE_METHOD[zone];
  if (NORTH_AMERICA.test(zone)) return 'isna';
  return 'mwl';
}

export function recommendedMadhab(timezone?: string | null): AsrMadhab {
  return HANAFI_ZONES.has(timezone || '') ? 'hanafi' : 'standard';
}

export type ResolvedCalc = { method: CalcMethod; methodId: number; madhab: AsrMadhab; school: 0 | 1; autoMethod: boolean; autoMadhab: boolean };

export function resolvePrayerCalc(settings: { calc_method?: string | null; asr_madhab?: string | null; timezone?: string | null } | null | undefined): ResolvedCalc {
  const choice = settings?.calc_method as CalcChoice | undefined;
  const autoMethod = !choice || choice === 'auto' || !(choice in METHOD_ID);
  const method = autoMethod ? recommendedMethod(settings?.timezone) : (choice as CalcMethod);
  const madhabChoice = settings?.asr_madhab as MadhabChoice | undefined;
  const autoMadhab = !madhabChoice || madhabChoice === 'auto' || (madhabChoice !== 'standard' && madhabChoice !== 'hanafi');
  const madhab = autoMadhab ? recommendedMadhab(settings?.timezone) : (madhabChoice as AsrMadhab);
  return { method, methodId: METHOD_ID[method], madhab, school: madhab === 'hanafi' ? 1 : 0, autoMethod, autoMadhab };
}

/** Query-string suffix for GET /prayers. */
export function calcQuery(calc: ResolvedCalc) {
  return `&method=${calc.methodId}&school=${calc.school}`;
}
