export interface CuratedCommunity {
  /** Clean URL slug used in /c/[slug] (no @domain) */
  slug: string;
  /** Clean handle shown in UI, e.g. "gaming" -> rendered as c/gaming */
  name: string;
  /** Friendly display title */
  label: string;
  /** Underlying Lemmy query name (e.g. "memes@lemmy.ml" or "technology@lemmy.world") */
  lemmyName: string;
  /** Short consumer-friendly description */
  tagline: string;
}

export interface TopicCategory {
  slug: string;
  title: string;
  description: string;
  icon:
    | "gamepad-2"
    | "cpu"
    | "palette"
    | "film"
    | "smile"
    | "globe"
    | "map-pin"
    | "book-open"
    | "atom"
    | "message-circle"
    | "music"
    | "utensils";
  accent: string;
  searchKeywords?: string[];
  excludeNames?: string[];
  communities: CuratedCommunity[];
}

export const TOPIC_CATEGORIES: TopicCategory[] = [
  {
    slug: "gaming",
    title: "Gaming",
    description: "PC, console, indie, retro gaming news and discussions.",
    icon: "gamepad-2",
    accent: "from-violet-500/20 to-indigo-500/10 text-violet-500",
    communities: [
      {
        slug: "games",
        name: "games",
        label: "Games",
        lemmyName: "games@lemmy.world",
        tagline: "All things video games, releases, and trailers",
      },
      {
        slug: "gaming",
        name: "gaming",
        label: "Gaming",
        lemmyName: "gaming@lemmy.ml",
        tagline: "Community gaming highlights and clips",
      },
      {
        slug: "pcgaming",
        name: "pcgaming",
        label: "PC Gaming",
        lemmyName: "pcgaming@lemmy.ca",
        tagline: "Hardware, Steam, and PC releases",
      },
      {
        slug: "retrogaming",
        name: "retrogaming",
        label: "Retro Gaming",
        lemmyName: "retrogaming@lemmy.world",
        tagline: "Classic consoles, arcade gems, and preservation",
      },
      {
        slug: "linux_gaming",
        name: "linux_gaming",
        label: "Linux & Steam Deck",
        lemmyName: "linux_gaming@lemmy.world",
        tagline: "Proton, SteamOS, and open gaming",
      },
    ],
  },
  {
    slug: "tech",
    title: "Tech",
    description: "Software, hardware, AI, privacy, and open-source builders.",
    icon: "cpu",
    accent: "from-sky-500/20 to-cyan-500/10 text-sky-500",
    communities: [
      {
        slug: "technology",
        name: "technology",
        label: "Technology",
        lemmyName: "technology@lemmy.world",
        tagline: "Breaking tech news and industry trends",
      },
      {
        slug: "programming",
        name: "programming",
        label: "Programming",
        lemmyName: "programming@programming.dev",
        tagline: "Software engineering, languages, and architecture",
      },
      {
        slug: "selfhosted",
        name: "selfhosted",
        label: "Self-Hosted",
        lemmyName: "selfhosted@lemmy.world",
        tagline: "Home servers, Docker, and personal clouds",
      },
      {
        slug: "linux",
        name: "linux",
        label: "Linux",
        lemmyName: "linux@lemmy.ml",
        tagline: "Desktop Linux, distros, and open source",
      },
      {
        slug: "android",
        name: "android",
        label: "Android",
        lemmyName: "android@lemmy.world",
        tagline: "Phones, apps, and mobile ecosystem",
      },
    ],
  },
  {
    slug: "art-photography",
    title: "Art & Photography",
    description: "Visual art, street and wildlife photography, and design.",
    icon: "palette",
    accent: "from-rose-500/20 to-pink-500/10 text-rose-500",
    communities: [
      {
        slug: "photography",
        name: "photography",
        label: "Photography",
        lemmyName: "photography@lemmy.world",
        tagline: "Portraits, landscapes, gear, and critiques",
      },
      {
        slug: "digitalart",
        name: "digitalart",
        label: "Digital Art",
        lemmyName: "digitalart@lemmy.world",
        tagline: "Illustrations, 3D renders, and concept art",
      },
      {
        slug: "artshare",
        name: "artshare",
        label: "Art Share",
        lemmyName: "artshare@lemmy.world",
        tagline: "Original artwork shared by creators",
      },
      {
        slug: "pics",
        name: "pics",
        label: "Pics",
        lemmyName: "pics@lemmy.world",
        tagline: "Compelling snapshots from around the world",
      },
      {
        slug: "analog",
        name: "analog",
        label: "Film Photography",
        lemmyName: "analog@lemmy.world",
        tagline: "35mm, medium format, and darkroom craft",
      },
    ],
  },
  {
    slug: "movies-tv",
    title: "Movies & TV",
    description: "Film reviews, trailers, series discussions, and cinema.",
    icon: "film",
    accent: "from-amber-500/20 to-yellow-500/10 text-amber-600",
    communities: [
      {
        slug: "movies",
        name: "movies",
        label: "Movies",
        lemmyName: "movies@lemmy.world",
        tagline: "Cinema news, reviews, and film talk",
      },
      {
        slug: "television",
        name: "television",
        label: "Television",
        lemmyName: "television@lemmy.world",
        tagline: "Shows, streaming hits, and episode threads",
      },
      {
        slug: "moviesandtv",
        name: "moviesandtv",
        label: "Movies & TV Shows",
        lemmyName: "moviesandtv@lemmy.film",
        tagline: "Curated film and TV discussions",
      },
      {
        slug: "trailers",
        name: "trailers",
        label: "Trailers",
        lemmyName: "trailers@lemmy.blahaj.zone",
        tagline: "New movie and series trailers",
      },
    ],
  },
  {
    slug: "memes",
    title: "Memes",
    description: "Daily laughs, internet culture, and relatable humor.",
    icon: "smile",
    accent: "from-yellow-500/20 to-lime-500/10 text-yellow-500",
    communities: [
      {
        slug: "memes",
        name: "memes",
        label: "Memes",
        lemmyName: "memes@lemmy.ml",
        tagline: "Top internet memes and funny posts",
      },
      {
        slug: "programmerhumor",
        name: "programmerhumor",
        label: "Programmer Humor",
        lemmyName: "programmerhumor@lemmy.ml",
        tagline: "Dev jokes, bugs, and production stories",
      },
      {
        slug: "science_memes",
        name: "science_memes",
        label: "Science Memes",
        lemmyName: "science_memes@mander.xyz",
        tagline: "Nerdy physics, math, and bio humor",
      },
      {
        slug: "lemmyshitpost",
        name: "lemmyshitpost",
        label: "Shitposts",
        lemmyName: "lemmyshitpost@lemmy.world",
        tagline: "Chaotic internet humor and meta jokes",
      },
    ],
  },
  {
    slug: "world-news",
    title: "World News",
    description: "Global headlines, science breakthroughs, and deep reads.",
    icon: "globe",
    accent: "from-emerald-500/20 to-teal-500/10 text-emerald-500",
    communities: [
      {
        slug: "world",
        name: "world",
        label: "World News",
        lemmyName: "world@lemmy.world",
        tagline: "International headlines and global affairs",
      },
      {
        slug: "worldnews",
        name: "worldnews",
        label: "World Headlines",
        lemmyName: "worldnews@lemmy.ml",
        tagline: "Major international news stories",
      },
      {
        slug: "news",
        name: "news",
        label: "News",
        lemmyName: "news@lemmy.world",
        tagline: "Current events and investigative journalism",
      },
      {
        slug: "science",
        name: "science",
        label: "Science",
        lemmyName: "science@lemmy.world",
        tagline: "Peer-reviewed discoveries and space exploration",
      },
    ],
  },
  {
    slug: "india-local",
    title: "India & Local",
    description: "Indian news, cricket, cities, culture, and regional stories.",
    icon: "map-pin",
    accent: "from-lime-600/20 to-yellow-500/10 text-lime-700",
    communities: [
      {
        slug: "india",
        name: "india",
        label: "India",
        lemmyName: "india@lemmy.ml",
        tagline: "Discussions, culture, and life across India",
      },
      {
        slug: "indianews",
        name: "indianews",
        label: "India News",
        lemmyName: "indianews@lemmy.run",
        tagline: "Current affairs and headlines from India",
      },
      {
        slug: "cricket",
        name: "cricket",
        label: "Cricket",
        lemmyName: "cricket@lemmy.world",
        tagline: "Match threads, IPL, and world cricket",
      },
      {
        slug: "bangalore",
        name: "bangalore",
        label: "Bengaluru",
        lemmyName: "bangalore@lemmy.world",
        tagline: "Namma Bengaluru local updates and city life",
      },
    ],
  },
  {
    slug: "books",
    title: "Books",
    description: "Reading recommendations, fiction, sci-fi, and comics.",
    icon: "book-open",
    accent: "from-indigo-500/20 to-blue-500/10 text-indigo-500",
    communities: [
      {
        slug: "books",
        name: "books",
        label: "Books",
        lemmyName: "books@lemmy.ml",
        tagline: "Book reviews, reading lists, and literature",
      },
      {
        slug: "fantasy",
        name: "fantasy",
        label: "Fantasy",
        lemmyName: "fantasy@lemmy.ml",
        tagline: "Epic fantasy worlds, authors, and series",
      },
      {
        slug: "comicbooks",
        name: "comicbooks",
        label: "Comic Books",
        lemmyName: "comicbooks@lemmy.world",
        tagline: "Graphic novels, indie comics, and issues",
      },
      {
        slug: "fiction",
        name: "fiction",
        label: "Fiction",
        lemmyName: "fiction@literature.cafe",
        tagline: "Novels, short stories, and literary fiction",
      },
    ],
  },
  {
    slug: "science-space",
    title: "Science & Space",
    description: "Astronomy, physics, biology, climate, and discoveries.",
    icon: "atom",
    accent: "from-cyan-500/20 to-blue-500/10 text-cyan-500",
    searchKeywords: ["science", "space", "physics", "askscience", "astronomy"],
    excludeNames: ["science_memes"],
    communities: [
      {
        slug: "science",
        name: "science",
        label: "Science",
        lemmyName: "science@lemmy.world",
        tagline: "Peer-reviewed discoveries and research",
      },
      {
        slug: "askscience",
        name: "askscience",
        label: "Ask Science",
        lemmyName: "askscience@lemmy.world",
        tagline: "Science questions answered by enthusiasts",
      },
      {
        slug: "space",
        name: "space",
        label: "Space",
        lemmyName: "space@lemmy.ml",
        tagline: "Rockets, telescopes, and cosmic exploration",
      },
    ],
  },
  {
    slug: "ask-stories",
    title: "Ask & Discussion",
    description: "Questions, life tips, TIL facts, and interesting threads.",
    icon: "message-circle",
    accent: "from-fuchsia-500/20 to-purple-500/10 text-fuchsia-500",
    searchKeywords: ["asklemmy", "nostupidquestions", "til", "youshouldknow"],
    excludeNames: ["herpetology"],
    communities: [
      {
        slug: "asklemmy",
        name: "asklemmy",
        label: "Ask Lemmy",
        lemmyName: "asklemmy@lemmy.ml",
        tagline: "Open questions and lively discussions",
      },
      {
        slug: "nostupidquestions",
        name: "nostupidquestions",
        label: "No Stupid Questions",
        lemmyName: "nostupidquestions@lemmy.world",
        tagline: "Ask anything without judgement",
      },
      {
        slug: "til",
        name: "til",
        label: "Today I Learned",
        lemmyName: "til@lemmy.world",
        tagline: "Surprising facts and everyday discoveries",
      },
    ],
  },
  {
    slug: "music",
    title: "Music",
    description: "New releases, album talk, genres, and live sets.",
    icon: "music",
    accent: "from-pink-500/20 to-rose-500/10 text-pink-500",
    searchKeywords: ["music", "metal", "hiphop", "indiemusic", "electronicmusic"],
    communities: [
      {
        slug: "music",
        name: "music",
        label: "Music",
        lemmyName: "music@lemmy.world",
        tagline: "Songs, albums, artists, and music news",
      },
      {
        slug: "metal",
        name: "metal",
        label: "Metal",
        lemmyName: "metal@lemmy.world",
        tagline: "Heavy riffs, albums, and scene updates",
      },
    ],
  },
  {
    slug: "food",
    title: "Food & Cooking",
    description: "Home recipes, kitchen tips, baking, and comfort food.",
    icon: "utensils",
    accent: "from-lime-500/20 to-emerald-500/10 text-lime-600",
    searchKeywords: ["cooking", "food", "recipes", "baking"],
    communities: [
      {
        slug: "cooking",
        name: "cooking",
        label: "Cooking",
        lemmyName: "cooking@lemmy.world",
        tagline: "Recipes, techniques, and home meals",
      },
      {
        slug: "foodporn",
        name: "foodporn",
        label: "Food Porn",
        lemmyName: "foodporn@lemmy.world",
        tagline: "Mouth-watering dishes and plating",
      },
    ],
  },
];

export const TOPIC_DISCOVERY_KEYWORDS: Record<
  string,
  { keywords: string[]; excludeNames?: string[]; minSubs?: number }
> = {
  gaming: {
    keywords: ["gaming", "games", "pcgaming", "nintendo", "indiegaming"],
    minSubs: 300,
  },
  tech: {
    keywords: ["technology", "programming", "linux", "privacy", "selfhosted"],
    minSubs: 300,
  },
  "art-photography": {
    keywords: ["photography", "digitalart", "artshare", "traditional_art", "pics"],
    excludeNames: ["startrek"],
    minSubs: 300,
  },
  "movies-tv": {
    keywords: ["movies", "television", "anime", "trailers"],
    minSubs: 300,
  },
  memes: {
    keywords: ["memes", "programmerhumor", "lemmyshitpost", "shitpost"],
    minSubs: 300,
  },
  "world-news": {
    keywords: ["worldnews", "news", "politics"],
    excludeNames: ["science_memes"],
    minSubs: 300,
  },
  "india-local": {
    keywords: ["india", "cricket", "indianews", "bangalore"],
    excludeNames: ["indiana", "hotindianactresses", "indiangirls"],
    minSubs: 100,
  },
  books: {
    keywords: ["books", "fantasy", "scifi", "comicbooks", "fiction"],
    minSubs: 200,
  },
  "science-space": {
    keywords: ["science", "space", "askscience", "physics", "astronomy"],
    excludeNames: ["science_memes"],
    minSubs: 300,
  },
  "ask-stories": {
    keywords: ["asklemmy", "nostupidquestions", "til", "youshouldknow", "showerthoughts"],
    excludeNames: ["herpetology"],
    minSubs: 300,
  },
  music: {
    keywords: ["music", "metal", "hiphop", "alternativenation"],
    minSubs: 200,
  },
  food: {
    keywords: ["cooking", "food", "foodporn", "recipes", "baking"],
    minSubs: 200,
  },
};

export const FEATURED_COMMUNITIES: CuratedCommunity[] = [
  TOPIC_CATEGORIES[0].communities[0], // games
  TOPIC_CATEGORIES[1].communities[0], // technology
  TOPIC_CATEGORIES[5].communities[0], // world
  TOPIC_CATEGORIES[4].communities[0], // memes
  TOPIC_CATEGORIES[2].communities[0], // photography
  TOPIC_CATEGORIES[3].communities[0], // movies
  TOPIC_CATEGORIES[6].communities[0], // india
  TOPIC_CATEGORIES[7].communities[0], // books
];

const CURATED_BY_SLUG = new Map<string, CuratedCommunity>();
const CURATED_BY_LEMMY_NAME = new Map<string, CuratedCommunity>();

for (const topic of TOPIC_CATEGORIES) {
  for (const community of topic.communities) {
    CURATED_BY_SLUG.set(community.slug.toLowerCase(), community);
    CURATED_BY_LEMMY_NAME.set(community.lemmyName.toLowerCase(), community);
  }
}

export function findTopicBySlug(slug: string): TopicCategory | undefined {
  return TOPIC_CATEGORIES.find((t) => t.slug === slug.toLowerCase());
}

export function findCuratedBySlug(slug: string): CuratedCommunity | undefined {
  return CURATED_BY_SLUG.get(slug.toLowerCase());
}

export function findCuratedByLemmyName(
  lemmyName: string
): CuratedCommunity | undefined {
  return CURATED_BY_LEMMY_NAME.get(lemmyName.toLowerCase());
}
