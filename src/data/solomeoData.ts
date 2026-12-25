export interface FilmChapter {
  start: number;
  end: number;
  roman: string;
  year: string;
  title: string;
  caption: string;
}

export interface GalleryHeadline {
  id: string;
  start: number;
  peak: number;
  end: number;
  eyebrow: string;
  title: string;
  subtitle: string;
}

export interface LookItem {
  id: string;
  lookNumber: string;
  year: string;
  title: string;
  house: 'Brunello Cucinelli' | 'Loro Piana Reference' | 'Sartoria Solomeo';
  category: string;
  fiber: string;
  origin: string;
  palette: string;
  story: string;
  image: string;
  sourceUrl: string;
  side?: 'left' | 'right';
  bayZ?: number;
  garmentTints?: string[];
}

export const FILM_CHAPTERS: FilmChapter[] = [
  {
    start: 0,
    end: 4.4,
    roman: 'I',
    year: '1978',
    title: 'The Hamlet of Solomeo',
    caption: 'A fourteenth-century Umbrian stone sanctuary restored to honor beauty, light, and human dignity.',
  },
  {
    start: 4.4,
    end: 9.0,
    roman: 'II',
    year: '1985',
    title: 'Quiet Architecture & Craft',
    caption: 'Where artisans work beneath open sky, shaping noble cashmere, wool, and silk for generations.',
  },
  {
    start: 9.0,
    end: 12.8,
    roman: 'III',
    year: '2008',
    title: 'Sartoria Solomeo',
    caption: 'Chalk, shears, and unhurried hands — every lapel rolled softly with effortless Italian sprezzatura.',
  },
  {
    start: 12.8,
    end: 17.0,
    roman: 'IV',
    year: '2026',
    title: 'The Flagship Atelier',
    caption: 'Step inside the Maison: living textures, warm travertine, and timeless silhouettes.',
  },
];

export const GALLERY_HEADLINES: GalleryHeadline[] = [
  {
    id: 'welcome',
    start: 0.02,
    peak: 0.10,
    end: 0.19,
    eyebrow: 'Wing I · Knitwear & Outerwear',
    title: 'Tactile Warmth',
    subtitle: 'Hand-finished cashmere & double-faced coats',
  },
  {
    id: 'tailoring',
    start: 0.24,
    peak: 0.34,
    end: 0.44,
    eyebrow: 'Wing II · Sartoria Solomeo',
    title: 'Soft Architecture',
    subtitle: 'Deconstructed shoulders · natural drape',
  },
  {
    id: 'palette',
    start: 0.48,
    peak: 0.58,
    end: 0.68,
    eyebrow: 'Wing III · Noble Fibers',
    title: 'Colors of Umbria',
    subtitle: 'Oatmeal · Stone · Travertine · Espresso',
  },
];

export const ARCHIVE_LOOKS: LookItem[] = [
  // 8 Boutique Showroom Bays (4 Left, 4 Right) — paired with 3D racks, garments, display tables & busts!
  {
    id: 'cashmere-crew',
    lookNumber: '001',
    year: '1978',
    title: 'Oatmeal Cable Cashmere',
    house: 'Brunello Cucinelli',
    category: 'Knitwear Icon',
    fiber: '100% Inner-Mongolian Cashmere (4-Ply)',
    origin: 'Solomeo, Umbria',
    palette: 'Oatmeal · Chalk · Warm Stone',
    story: 'Born from the founding dream of bringing luminous, serene hues to pure cashmere. Hand-linked seams and soft brushed loft create an effortless heirloom knit.',
    image: '/assets/look_01.jpg',
    sourceUrl: 'https://shop.brunellocucinelli.com/en-in/',
    side: 'left',
    bayZ: -5.5,
    garmentTints: ['#dfd5c5', '#c8bba8', '#8d7f70', '#f0ebe1'],
  },
  {
    id: 'sartoria-blazer',
    lookNumber: '002',
    year: '1987',
    title: 'Espresso Wool Sartoria Suit',
    house: 'Sartoria Solomeo',
    category: 'Menswear Tailoring',
    fiber: 'Superfine Virgin Wool & Cashmere Flannel',
    origin: 'Solomeo Atelier',
    palette: 'Roasted Chestnut · Espresso · Horn',
    story: 'Deconstructed shoulders, a softly rolled lapel, and half-canvas construction define the Italian sprezzatura silhouette bridging sartorial rigor and ease.',
    image: '/assets/look_02.jpg',
    sourceUrl: 'https://shop.brunellocucinelli.com/en-in/',
    side: 'right',
    bayZ: -5.5,
    garmentTints: ['#6a4c38', '#4d3a2c', '#9d856d', '#d9cebd'],
  },
  {
    id: 'camel-overcoat',
    lookNumber: '003',
    year: '1994',
    title: 'Double-Faced Camel Overcoat',
    house: 'Loro Piana Reference',
    category: 'Outerwear',
    fiber: '100% Baby Camelhair & Cashmere Blend',
    origin: 'Biella & Solomeo Heritage',
    palette: 'Warm Camel · Sand · Espresso',
    story: 'Unlined hand-split double cloth flows effortlessly across the shoulder like warm architecture in motion, layered over tonal turtleneck knitwear.',
    image: '/assets/look_03.jpg',
    sourceUrl: 'https://ii.loropiana.com/en/',
    side: 'left',
    bayZ: -16.0,
    garmentTints: ['#bc9873', '#9d7c5c', '#d8c7b1', '#5a493b'],
  },
  {
    id: 'monili-cardigan',
    lookNumber: '004',
    year: '2001',
    title: 'Ribbed Pearl Cashmere Cardigan',
    house: 'Brunello Cucinelli',
    category: 'Womenswear Signature',
    fiber: 'Featherweight Cashmere & Eco-Brass Monili',
    origin: 'Solomeo Handwork Guild',
    palette: 'Pearl Ivory · Travertine · Antique Brass',
    story: 'Plush fisherman rib paired with delicate faceted micro-bead accents along the trim — quiet luminosity meant to catch soft afternoon light.',
    image: '/assets/look_04.jpg',
    sourceUrl: 'https://shop.brunellocucinelli.com/en-in/',
    side: 'right',
    bayZ: -16.0,
    garmentTints: ['#eae3d7', '#cec6b9', '#948b80', '#3d3935'],
  },
  {
    id: 'slate-tuxedo',
    lookNumber: '005',
    year: '2008',
    title: 'Evening Shawl-Lapel Dinner Jacket',
    house: 'Brunello Cucinelli',
    category: 'Evening Sartoria',
    fiber: 'Carded Cashmere Flannel & Satin Lapel',
    origin: 'Solomeo, Umbria',
    palette: 'Charcoal Obsidian · Warm Walnut · Chalk',
    story: 'Challenging rigid evening dress with supple Italian drape, paired effortlessly with a fine-gauge cashmere turtleneck against carved walnut paneling.',
    image: '/assets/look_06.jpg',
    sourceUrl: 'https://shop.brunellocucinelli.com/en-in/',
    side: 'left',
    bayZ: -26.5,
    garmentTints: ['#2f2c29', '#4f4a45', '#878078', '#dcd5c9'],
  },
  {
    id: 'linen-sprezzatura',
    lookNumber: '006',
    year: '2014',
    title: 'Unlined Ivory Linen-Silk Blazer',
    house: 'Brunello Cucinelli',
    category: 'Spring / Summer',
    fiber: 'Linen, Mulberry Silk & Superfine Wool',
    origin: 'Umbrian Tailoring School',
    palette: 'Alabaster · Chambray · Snuff Suede',
    story: 'Cut with airy generosity for Mediterranean afternoons, balancing crisp natural slub texture with unhurried Italian poise.',
    image: '/assets/look_07.jpg',
    sourceUrl: 'https://shop.brunellocucinelli.com/en-in/',
    side: 'right',
    bayZ: -26.5,
    garmentTints: ['#f0ebe1', '#d6cfc2', '#9ea6aa', '#6e5d4e'],
  },
  {
    id: 'atelier-bench',
    lookNumber: '007',
    year: '2018',
    title: 'Bespoke Herringbone Pattern Study',
    house: 'Sartoria Solomeo',
    category: 'Artisanal Heritage',
    fiber: 'Chalked Virgin Wool Herringbone & Brass Shears',
    origin: 'Castle of Solomeo',
    palette: 'Walnut · Tobacco · Warm Slate',
    story: 'The human hand remains irreplaceable: every armhole, lapel roll, and chalk mark carries generations of quiet Umbrian tailoring intelligence.',
    image: '/assets/look_11.jpg',
    sourceUrl: 'https://shop.brunellocucinelli.com/en-in/',
    side: 'left',
    bayZ: -37.0,
    garmentTints: ['#6a5543', '#4e3f32', '#9e8c78', '#c8bba8'],
  },
  {
    id: 'cashmere-archive',
    lookNumber: '008',
    year: '2026',
    title: 'The Palette of Umbria Knit Stack',
    house: 'Brunello Cucinelli',
    category: 'Color Archive',
    fiber: 'Pure Combed Cashmere Dye Swatches',
    origin: 'Solomeo Dye House',
    palette: 'Charcoal · Taupe · Oatmeal · Chalk',
    story: 'Every seasonal collection begins not with fleeting trends, but with dawn light over travertine walls, olive groves, river stone, and warm earth.',
    image: '/assets/look_10.jpg',
    sourceUrl: 'https://shop.brunellocucinelli.com/en-in/',
    side: 'right',
    bayZ: -37.0,
    garmentTints: ['#5b5752', '#a89d8e', '#dfd5c5', '#f3eee4'],
  },
  // Additional Archive Carousel Highlights
  {
    id: 'vicuna-shawl',
    lookNumber: '009',
    year: '2005',
    title: 'Andean Vicuña & Cashmere Drapes',
    house: 'Loro Piana Reference',
    category: 'Noble Fibers',
    fiber: 'Pure Vicuña & Unbleached Cashmere',
    origin: 'Piedmont Finishing Mill',
    palette: 'Cinnamon · Chestnut · Ivory',
    story: 'Spun at microscopic fineness and gently washed in Alpine spring water to reveal an almost liquid luster and weightless warmth.',
    image: '/assets/look_05.jpg',
    sourceUrl: 'https://ii.loropiana.com/en/',
  },
  {
    id: 'suede-loafers',
    lookNumber: '010',
    year: '2022',
    title: 'Hand-Stitched Sand Suede Loafers',
    house: 'Loro Piana Reference',
    category: 'Footwear Craft',
    fiber: 'Water-Repellent Calf Suede',
    origin: 'Marche Shoemaking Guild',
    palette: 'Warm Sand · Raw Cream',
    story: 'Constructed on a flexible unlined last for whisper-soft comfort from cobblestone piazzas to quiet salon evenings.',
    image: '/assets/look_09.jpg',
    sourceUrl: 'https://ii.loropiana.com/en/',
  },
  {
    id: 'weekender-leather',
    lookNumber: '011',
    year: '2025',
    title: 'Supple Cognac Leather Weekender',
    house: 'Loro Piana Reference',
    category: 'Leather Goods',
    fiber: 'Full-Grain Drum-Dyed Calfskin',
    origin: 'Italian Leather Guild',
    palette: 'Cognac · Antique Gold',
    story: 'Tumbled gently for a butter-soft patina that deepens across decades of travel, lined softly with pure cashmere.',
    image: '/assets/look_12.jpg',
    sourceUrl: 'https://ii.loropiana.com/en/',
  },
  {
    id: 'silk-trench',
    lookNumber: '012',
    year: '2024',
    title: 'Parchment Gabardine Trench Coat',
    house: 'Brunello Cucinelli',
    category: 'Womenswear Fluid',
    fiber: 'Matte Silk Twill & Cotton Gabardine',
    origin: 'Solomeo Atelier',
    palette: 'Parchment · Stone · Smoked Horn',
    story: 'Designed for effortless movement across seasons, echoing the quiet geometry of classical stone colonnades.',
    image: '/assets/look_08.jpg',
    sourceUrl: 'https://shop.brunellocucinelli.com/en-in/',
  },
];
