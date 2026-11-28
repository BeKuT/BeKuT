// ============================================================
// replay-map-meta.js — метаданные карт для видео-реплеев.
//
// map  — границы игрового мира (mapCoord0/mapCoord1 из level.blk).
// tank — границы тактической карты наземки (tankMapCoord0/1).
// Локальные фоны лежат в assets/replay-maps/<level>_map.png и
// assets/replay-maps/<level>_tankmap.png.
// ============================================================

export const DEFAULT_MAP_BOUNDS = Object.freeze({
    x0: -32768,
    z0: -32768,
    x1: 32768,
    z1: 32768,
});

// Слаг уровня -> границы мира. Формат: [x0, z0, x1, z1].
export const LEVEL_META = Object.freeze({
    air_afghan: { map: [-65536, -65536, 65536, 65536] },
    air_africa_desert: { map: [-32768, -32768, 32768, 32768] },
    air_archipelago: { map: [-131072, -131072, 131072, 131072] },
    air_denmark: { map: [-65536, -65536, 65536, 65536] },
    air_equatorial_island: { map: [-65536, -65536, 65536, 65536] },
    air_falklands: { map: [-65536, -65536, 65536, 65536] },
    air_grand_canyon: { map: [-65536, -65536, 65536, 65536] },
    air_israel: { map: [-65536, -65536, 65536, 65536] },
    air_kamchatka: { map: [-65536, -65536, 65536, 65536] },
    air_ladoga: { map: [-32768, -32768, 32768, 32768] },
    air_mysterious_valley: { map: [-65536, -65536, 65536, 65536] },
    air_normandy: { map: [-32768, -32768, 32768, 32768] },
    air_pyrenees: { map: [-65536, -65536, 65536, 65536] },
    air_race_africa_canyon: { map: [-8192, -8192, 8192, 8192] },
    air_race_phiphi_islands: { map: [-5460, -5460, 5460, 5460] },
    air_skyscraper_city: { map: [-32768, -32768, 32768, 32768] },
    air_smolensk: { map: [-65536, -65536, 65536, 65536] },
    air_south_eastern_city: { map: [-65536, -65536, 65536, 65536] },
    air_southeastern_cliffs: { map: [-65536, -65536, 65536, 65536] },
    air_vietnam: { map: [-65536, -65536, 65536, 65536] },
    avg_abandoned_factory: { map: [-32768, -32768, 32768, 32768], tank: [1024, 1024, 3072, 3072] },
    avg_abandoned_town: { map: [-32768, -32768, 32768, 32768], tank: [-2048, -2048, 2048, 2048] },
    avg_africa_desert: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_alaska_town: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_american_valley: { map: [-32768, -32768, 32768, 32768], tank: [1024, 1024, 3072, 3072] },
    avg_aral_sea: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_arctic: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_ardennes: { map: [-16384, -16384, 16384, 16384], tank: [0, 0, 4096, 4096] },
    avg_ardennes_snow: { map: [-16384, -16384, 16384, 16384], tank: [0, 0, 4096, 4096] },
    avg_berlin: { map: [-28672, -45056, 36864, 20480], tank: [1024, 0, 3072, 2048] },
    avg_breslau: { map: [-32768, -32768, 32768, 32768], tank: [-2048, -2048, 2048, 2048] },
    avg_container_port: { map: [-16384, -16384, 16384, 16384], tank: [-2048, -2048, 2048, 2048] },
    avg_eastern_europe: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_egypt_sinai: { map: [-65536, -65536, 65536, 65536], tank: [0, 0, 4096, 4096] },
    avg_european_fortress: { map: [-16384, -16384, 16384, 16384], tank: [-2048, -4096, 2048, 0] },
    avg_falklands: { map: [-65536, -65536, 65536, 65536], tank: [1119.87, 1894.04, 2919.87, 3694.04] },
    avg_finland: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 2048, 2048] },
    avg_football_field: { map: [-8192, -8192, 8192, 8192], tank: [-170, -170, 170, 170] },
    avg_fulda: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_greece: { map: [-32768, -32768, 32768, 32768], tank: [-1024, -1024, 1024, 1024] },
    avg_guadalcanal: { map: [-12288, -28672, 53248, 36864], tank: [0, 2048, 2048, 4096] },
    avg_hurtgen: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_iberian_castle: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_ireland: { map: [-16384, -16384, 16384, 16384], tank: [0, 0, 2048, 2048] },
    avg_israel: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_japan: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_karantan: { map: [0, 0, 4096, 4096], tank: [0, 0, 4096, 4096] },
    avg_karelia_forest_a: { map: [-16384, -16384, 16384, 16384], tank: [4096, -2048, 6144, 0] },
    avg_karpaty_passage: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 2048, 2048] },
    avg_korea_lake: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 2048, 2048] },
    avg_krymsk: { map: [-36864, -49152, 28672, 16384], tank: [0, 0, 4096, 4096] },
    avg_kursk_villages: { map: [-40960, -40960, 24576, 24576], tank: [0, 0, 4096, 4096] },
    avg_lazzaro_italy_new_city: { map: [-32768, -32768, 32768, 32768], tank: [-2048, -2048, 2048, 2048] },
    avg_maginot_rework: { map: [-3976, -3976, 6024, 6024], tank: [0, 0, 2048, 2048] },
    avg_mozdok: { map: [-22528, -41984, 43008, 23552], tank: [0, 0, 4096, 4096] },
    avg_netherlands: { map: [-32768, -32768, 32768, 32768], tank: [-2048, -2048, 2048, 2048] },
    avg_normandy: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_northern_india: { map: [-65536, -65536, 65536, 65536], tank: [-4096, -4096, 0, 0] },
    avg_northern_valley: { map: [-32768, -32768, 32768, 32768], tank: [-2048, -2048, 2048, 2048] },
    avg_nuclear_incident: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_poland: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_poland_snow: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_port_novorossiysk: { map: [-32768, -32768, 32768, 32768], tank: [28, 119, 3228, 3319] },
    avg_red_desert: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_rheinland: { map: [-32768, -33792, 32768, 31744], tank: [3040, 1591, 4094, 2645] },
    avg_sector_montmedy: { map: [-32768, -32768, 32768, 32768], tank: [-4096, 0, 0, 4096] },
    avg_sector_montmedy_snow: { map: [-32768, -32768, 32768, 32768], tank: [-4096, 0, 0, 4096] },
    avg_snow_alps: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 2048, 2048] },
    avg_soviet_range: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_soviet_suburban: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_soviet_suburban_snow: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_stalingrad_factory: { map: [-34688, -36864, 30848, 28672], tank: [0, 0, 4096, 4096] },
    avg_sweden: { map: [-16384, -16384, 16384, 16384], tank: [-2048, -2048, 2048, 2048] },
    avg_syria: { map: [-16380, -16380, 16380, 16380], tank: [-180, -1610, 1868, 438] },
    avg_training_ground: { map: [-8196, -8196, 8196, 8196], tank: [0, 0, 4096, 4096] },
    avg_tunisia_desert: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avg_vietnam_hills: { map: [-16384, -16384, 16384, 16384], tank: [-2048, -2048, 2048, 2048] },
    avg_vlaanderen: { map: [-16384, -16384, 16384, 16384], tank: [0, 0, 2048, 2048] },
    avg_volokolamsk: { map: [-16384, -16384, 16384, 16384], tank: [-2048, -2048, 2048, 2048] },
    avg_western_europe: { map: [-32768, -32768, 32768, 32768], tank: [-2048, -2048, 2048, 2048] },
    avn_africa_gulf: { map: [-32768, -32768, 32768, 32768], tank: [-4122, -216, 7878, 11784] },
    avn_aleutian_islands: { map: [-32768, -32768, 32768, 32768], tank: [-6144, -16384, 12288, 2048] },
    avn_alps_fjord: { map: [-32768, -32768, 32768, 32768], tank: [-9000, -4904, 9000, 13096] },
    avn_arabian_north_coast: { map: [-32768, -32768, 32768, 32768], tank: [-514, -512, 8703, 8704] },
    avn_bering_sea: { map: [-32768, -32768, 32768, 32768], tank: [-6500, -6500, 6500, 6500] },
    avn_blacksea_port: { map: [-32768, -32768, 32768, 32768], tank: [-6150, 150, 11850, 18150] },
    avn_coral_islands: { map: [-16384, -16384, 16384, 16384], tank: [-8192, -8192, 8192, 8192] },
    avn_england_shore: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avn_fiji: { map: [-32768, -32768, 32768, 32768], tank: [-6144, -6144, 6144, 6144] },
    avn_finland_islands: { map: [-32768, -32768, 32768, 32768], tank: [-16384, -16384, 16384, 16384] },
    avn_franz_josef_land: { map: [-32768, -32768, 32768, 32768], tank: [-16384, -32768, 16384, 0] },
    avn_fuego_islands: { map: [-32768, -32768, 32768, 32768], tank: [-4096, -12288, 20480, 12288] },
    avn_ice_port: { map: [-32768, -32768, 32768, 32768], tank: [-10240, -10240, 6144, 6144] },
    avn_ireland_bay: { map: [-32768, -32768, 32768, 32768], tank: [-4000, -4000, 8000, 8000] },
    avn_japan: { map: [-32768, -32768, 32768, 32768], tank: [-16384, -16384, 16384, 16384] },
    avn_mediterranean_port: { map: [-16384, -16384, 16384, 16384], tank: [-8192, -16384, 16384, 8192] },
    avn_new_zeland_cape: { map: [-32768, -32768, 32768, 32768], tank: [-12000, -6880, 12000, 17120] },
    avn_north_sea: { map: [-12288, -28672, 53248, 36864], tank: [-2000, -6000, 10000, 6000] },
    avn_northwestern_islands: { map: [-32768, -32768, 32768, 32768], tank: [0, 0, 4096, 4096] },
    avn_norway_islands: { map: [-32768, -32768, 32768, 32768], tank: [-10240, -6144, 6144, 10240] },
    avn_peleliu: { map: [-32768, -32768, 32768, 32768], tank: [-8192, -8192, 8192, 8192] },
    avn_phang_nga_bay_islands: { map: [-32768, -32768, 32768, 32768], tank: [-2245, -6895, 9755, 5105] },
    avn_san_francisco: { map: [-32768, -32768, 32768, 32768], tank: [-8192, -8192, 8192, 8192] },
    avn_south_africa: { map: [-32768, -32768, 32768, 32768], tank: [-5615, -13335, 10770, 3050] },
    avn_sunken_city: { map: [-32768, -32768, 32768, 32768], tank: [-436, 211, 5196, 5843] },
    avn_volcanic_island: { map: [-16384, -16384, 16384, 16384], tank: [-8192, -8192, 8192, 8192] },
    berlin: { map: [-32768, -32768, 32768, 32768] },
    britain: { map: [-18656, -33600, 46880, 31936] },
    bulge: { map: [-32768, -32768, 32768, 32768] },
    dover_strait: { map: [-65536, -65536, 65536, 65536] },
    guadalcanal: { map: [-32768, -32768, 32768, 32768] },
    guam: { map: [-32768, -32768, 32768, 32768] },
    honolulu: { map: [-65536, -65536, 65536, 65536] },
    hurtgen: { map: [-32768, -32768, 32768, 32768] },
    iwo_jima: { map: [-65536, -65536, 65536, 65536] },
    khalkhin_gol: { map: [-32768, -32768, 32768, 32768] },
    korea: { map: [-32768, -32768, 32768, 32768] },
    korsun: { map: [-32768, -32768, 32768, 32768] },
    krymsk: { map: [-32768, -32768, 32768, 32768] },
    kursk: { map: [-32768, -32768, 32768, 32768] },
    malta: { map: [-32768, -32768, 32768, 32768] },
    midway: { map: [-65536, -65536, 65536, 65536] },
    moscow: { map: [-65536, -65536, 65536, 65536] },
    mozdok: { map: [-32768, -32768, 32768, 32768] },
    mozdok_winter: { map: [-32768, -32768, 32768, 32768] },
    norway: { map: [-98304, -65536, 65536, 65536] },
    peleliu: { map: [-65536, -65536, 65536, 65536] },
    port_moresby: { map: [-32768, -32768, 32768, 32768] },
    ruhr: { map: [-32768, -32768, 32768, 32768] },
    saipan: { map: [-65536, -65536, 65536, 65536] },
    sicily: { map: [-32768, -32768, 32768, 32768] },
    spain: { map: [-65536, -65536, 65536, 65536] },
    stalingrad: { map: [-32768, -32768, 32768, 32768] },
    stalingrad_w: { map: [-32768, -32768, 32768, 32768] },
    tunisia: { map: [-32768, -32768, 32768, 32768] },
    wake_island: { map: [-32768, -32768, 32768, 32768] },
    zhengzhou: { map: [-32768, -32768, 32768, 32768] },
});

// Название карты из заголовка .wrpl/игры -> слаг уровня.
// Источник — missions_locations.csv / missions_versus.csv из игры.
// Ключи нормализуются: lower-case, ё -> е, без лишних пробелов.
export const MAP_NAME_TO_LEVEL = Object.freeze({
    // --- наземные карты ---
    'наступление на рейн': 'avg_rheinland',
    'advance to the rhine': 'avg_rheinland',
    'заброшенный завод': 'avg_abandoned_factory',
    'abandoned factory': 'avg_abandoned_factory',
    'аляска': 'avg_alaska_town',
    'alaska': 'avg_alaska_town',
    'американская пустыня': 'avg_american_valley',
    'american desert': 'avg_american_valley',
    'аральское море': 'avg_aral_sea',
    'aral sea': 'avg_aral_sea',
    'арктика': 'avg_arctic',
    'arctic': 'avg_arctic',
    'аттика': 'avg_greece',
    'attica': 'avg_greece',
    'арденны': 'avg_ardennes',
    'ardennes': 'avg_ardennes',
    'валлония': 'avg_ardennes',
    'wallonia': 'avg_ardennes',
    'пепельная река': 'avg_ireland',
    'ash river': 'avg_ireland',
    'берлин': 'avg_berlin',
    'berlin': 'avg_berlin',
    'бресслау': 'avg_breslau',
    'бреслау': 'avg_breslau',
    'breslau': 'avg_breslau',
    'грузовой порт': 'avg_container_port',
    'cargo port': 'avg_container_port',
    'карпаты': 'avg_karpaty_passage',
    'carpathians': 'avg_karpaty_passage',
    'восточная европа': 'avg_eastern_europe',
    'eastern europe': 'avg_eastern_europe',
    'эль-аламейн': 'avg_africa_desert',
    'el alamein': 'avg_africa_desert',
    'огненная дуга': 'avg_kursk_villages',
    'fire arc': 'avg_kursk_villages',
    'финляндия': 'avg_finland',
    'finland': 'avg_finland',
    'фландрия': 'avg_vlaanderen',
    'flanders': 'avg_vlaanderen',
    'ледяной перевал': 'avg_snow_alps',
    'frozen pass': 'avg_snow_alps',
    'фульда': 'avg_fulda',
    'fulda': 'avg_fulda',
    'золотой карьер': 'avg_northern_valley',
    'golden quarry': 'avg_northern_valley',
    'эпицентр': 'avg_nuclear_incident',
    'ground zero': 'avg_nuclear_incident',
    'хюртгенский лес': 'avg_hurtgen',
    'hurtgen forest': 'avg_hurtgen',
    'иберийский замок': 'avg_iberian_castle',
    'iberian castle': 'avg_iberian_castle',
    'япония': 'avg_japan',
    'japan': 'avg_japan',
    'джунгли': 'avg_guadalcanal',
    'jungle': 'avg_guadalcanal',
    'карелия': 'avg_karelia_forest_a',
    'karelia': 'avg_karelia_forest_a',
    'кубань': 'avg_krymsk',
    'kuban': 'avg_krymsk',
    'крымск': 'avg_krymsk',
    'krymsk': 'avg_krymsk',
    'курск': 'kursk',
    'kursk': 'kursk',
    'линия мажино': 'avg_sector_montmedy',
    'maginot line': 'avg_sector_montmedy',
    'мальта': 'malta',
    'malta': 'malta',
    'ближний восток': 'avg_syria',
    'middle east': 'avg_syria',
    'моздок': 'avg_mozdok',
    'mozdok': 'avg_mozdok',
    'нормандия': 'avg_normandy',
    'normandy': 'avg_normandy',
    'северный порт': 'avn_ice_port',
    'north port': 'avn_ice_port',
    'польша': 'avg_poland',
    'poland': 'avg_poland',
    'порт новороссийск': 'avg_port_novorossiysk',
    'port novorossiysk': 'avg_port_novorossiysk',
    'прадеш': 'avg_northern_india',
    'pradesh': 'avg_northern_india',
    'красная пустыня': 'avg_red_desert',
    'красные пески': 'avg_red_desert',
    'red desert': 'avg_red_desert',
    'скалистый каньон': 'air_grand_canyon',
    'rocky canyon': 'air_grand_canyon',
    'пески синая': 'sinai_02',
    'sands of sinai': 'sinai_02',
    'северск-13': 'avg_soviet_suburban',
    'seversk-13': 'avg_soviet_suburban',
    'синай': 'avg_egypt_sinai',
    'sinai': 'avg_egypt_sinai',
    'смоленск': 'air_smolensk',
    'smolensk': 'air_smolensk',
    'южная африка': 'avn_south_africa',
    'south africa': 'avn_south_africa',
    'космодром': 'avg_western_europe',
    'spaceport': 'avg_western_europe',
    'сталинград': 'avg_stalingrad_factory',
    'stalingrad': 'avg_stalingrad_factory',
    'сан-сити': 'avg_israel',
    'солнечный город': 'avg_israel',
    'sun city': 'avg_israel',
    'израиль': 'avg_israel',
    'israel': 'avg_israel',
    'швеция': 'avg_sweden',
    'sweden': 'avg_sweden',
    'испытательный полигон-2271': 'avg_soviet_range',
    'испытательный полигон — 2271': 'avg_soviet_range',
    'test site-2271': 'avg_soviet_range',
    'test site — 2271': 'avg_soviet_range',
    'тунис': 'avg_tunisia_desert',
    'tunisia': 'avg_tunisia_desert',
    'волоколамск': 'avg_volokolamsk',
    'volokolamsk': 'avg_volokolamsk',
    'крепость белая скала': 'avg_european_fortress',
    'white rock fortress': 'avg_european_fortress',
    // --- авиационные / смешанные карты ---
    'сирия': 'avg_syria',
    'syria': 'avg_syria',
    'затонувший город': 'avn_sunken_city',
    'sunken city': 'avn_sunken_city',
    'афганистан': 'air_afghan',
    'afghanistan': 'air_afghan',
    'афган': 'air_afghan',
    'afghan': 'air_afghan',
    'европейская провинция': 'european_province',
    'european province': 'european_province',
    'залив лайчжоу': 'avg_laizhou_bay',
    'laizhou bay': 'avg_laizhou_bay',
});

// Авиационный уровень -> наземный уровень с тактической картой.
const GROUND_ALIASES = Object.freeze({
    krymsk: 'avg_krymsk',
    mozdok: 'avg_mozdok',
    mozdok_winter: 'avg_mozdok',
    stalingrad: 'avg_stalingrad_factory',
    stalingrad_w: 'avg_stalingrad_factory',
    bulge: 'avg_ardennes',
    ardennes: 'avg_ardennes',
    korea: 'avg_korea_lake',
    alps: 'avg_snow_alps',
    falklands: 'avg_falklands',
    sinai_02: 'avg_egypt_sinai',
});

function normalizeName(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(/[’']/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

export function levelSlugFromHeader(level) {
    const raw = String(level || '').trim();
    if (!raw) return '';
    const base = raw.split(/[\\/]/).pop() || raw;
    return base.replace(/\.(bin|blk)$/i, '').toLowerCase();
}

export function levelForMapName(mapName) {
    const key = normalizeName(mapName);
    if (!key) return '';
    if (MAP_NAME_TO_LEVEL[key]) return MAP_NAME_TO_LEVEL[key];
    for (const [name, level] of Object.entries(MAP_NAME_TO_LEVEL)) {
        if (key.startsWith(name + ' ') || key.includes(' ' + name + ' ')) return level;
    }
    return '';
}

export function boundsForLevel(level) {
    const info = LEVEL_META[level];
    if (!info) return { ...DEFAULT_MAP_BOUNDS };
    const [x0, z0, x1, z1] = info.map;
    return { x0, z0, x1, z1 };
}

export function groundLevelFor(level) {
    const slug = String(level || '').toLowerCase();
    if (!slug) return '';
    if (slug.startsWith('avg_') || slug.startsWith('avn_')) return slug;
    if (GROUND_ALIASES[slug]) return GROUND_ALIASES[slug];
    if (LEVEL_META['avg_' + slug]) return 'avg_' + slug;
    return slug;
}

/**
 * Что рисовать на фоне для выбранного режима.
 *
 * ground — тактическая карта наземки (если реплей наземный),
 * air    — полная карта мира (для самолётов).
 *
 * @param {{ level?: string, mapName?: string, mode?: 'ground'|'air' }} params
 */
export function resolveVideoMap({ level, mapName, mode = 'ground' } = {}) {
    const headerLevel = levelSlugFromHeader(level);
    const byName = levelForMapName(mapName);
    // Уровень из заголовка реплея точнее названия карты: в названии может
    // быть сезонное уточнение или русская локализация. Название используем
    // только как запасной вариант, если заголовок пустой/неизвестный.
    const headerKnown = Boolean(headerLevel && LEVEL_META[headerLevel]);
    const slug = headerKnown ? headerLevel : (byName || headerLevel);
    const groundLevel = groundLevelFor(slug);
    const meta = LEVEL_META[slug] || LEVEL_META[groundLevel] || null;
    const groundMeta = LEVEL_META[groundLevel] || null;
    const tank = mode === 'ground' && groundMeta?.tank ? groundMeta.tank : null;

    if (tank) {
        return {
            headerLevel,
            slug,
            groundLevel,
            imageLevel: groundLevel,
            imageType: 'tank',
            bounds: { x0: tank[0], z0: tank[1], x1: tank[2], z1: tank[3] },
            candidates: [groundLevel + '_tankmap.png'],
        };
    }

    const map = meta?.map || null;
    const bounds = map
        ? { x0: map[0], z0: map[1], x1: map[2], z1: map[3] }
        : { ...DEFAULT_MAP_BOUNDS };
    return {
        headerLevel,
        slug,
        groundLevel,
        imageLevel: slug,
        imageType: 'air',
        bounds,
        candidates: [slug + '_map.png', slug + '_full.png'],
    };
}
