"""Authored game content for the first vertical slice.

Everything the server needs to validate an action lives here, and the same
data is sent to the browser (``client_content``) so the scenes, surfaces and
items are defined in exactly one place. All coordinates are world units in a
1000 x 620 scene (the close-up workshop uses 800 x 500).
"""

import base64
import math

# ---------------------------------------------------------------------------
# Items, tools and recipes
# ---------------------------------------------------------------------------

ITEMS = {
    "wood": {"name": "Spindlewood", "desc": "Light, springy branches from the Fernwild."},
    "fiber": {"name": "Silverleaf fiber", "desc": "Strong fern fiber for cord and weaving."},
    "stone": {"name": "River stone", "desc": "Smooth basalt from the Fernwild stream bed."},
    "amberfruit": {"name": "Amberfruit", "desc": "Sweet, resinous fruit. Sailbacks adore it."},
    "alloy": {"name": "Salvaged alloy", "desc": "Old colony metal, still good for repairs."},
    "seed": {"name": "Amberfruit seed", "desc": "Plant it in a planter box."},
    "lantern": {"name": "Solar lantern", "desc": "Glows at night when the homestead has power.", "placeable": True},
    "planter": {"name": "Planter box", "desc": "Grow amberfruit or garden crops at home.", "placeable": True},
    "bench": {"name": "Garden bench", "desc": "Somewhere to sit and watch the moons.", "placeable": True},
    "feeder": {"name": "Sailback feeder", "desc": "Stock it with amberfruit for your companion.", "placeable": True},
    "comb": {"name": "Grooming comb", "desc": "Gently groom a companion who trusts you.", "tool": True},
    "stall": {"name": "Market stall", "desc": "Set out things for the family to buy, even while you're away.", "placeable": True,
              "color": "#d98c5f", "glyph": "⌂"},
    # furniture and decoration (batch 2)
    "chair": {"name": "Spindle chair", "desc": "A light chair of bent spindlewood.", "placeable": True, "color": "#b98a5a", "glyph": "♜"},
    "endtable": {"name": "Side table", "desc": "Round, three-legged and steady.", "placeable": True, "color": "#a87a4f", "glyph": "◍"},
    "rug": {"name": "Woven rug", "desc": "Silverleaf fiber, braided and coiled. Other things can stand on it.", "placeable": True,
            "color": "#c46f4f", "glyph": "▭"},
    "bookshelf": {"name": "Bookshelf", "desc": "For logbooks, jars and odd finds.", "placeable": True, "color": "#8a5f3c", "glyph": "▥"},
    "pottedplant": {"name": "Potted fern", "desc": "A little piece of the Fernwild indoors.", "placeable": True, "color": "#5f9f6a", "glyph": "❦"},
    "floorlamp": {"name": "Floor lamp", "desc": "Glows warm after dark when the homestead has power.", "placeable": True,
                  "color": "#e9c77f", "glyph": "✺"},
    "bed": {"name": "Bed", "desc": "Take a rest here once a day. A cosier room rests you better.", "placeable": True,
            "color": "#7f9fc4", "glyph": "▬"},
    "fence": {"name": "Fence panel", "desc": "Rails of spindlewood. Line them up with the grid on.", "placeable": True,
              "color": "#9a7048", "glyph": "#"},
    "paint": {"name": "Paint", "desc": "Amberfruit pigment in fern oil. Repaints furniture and rooms.", "color": "#d9704a", "glyph": "✎"},
    "planks": {"name": "Spindlewood plank", "desc": "Split and planed at the workbench.", "color": "#c49a66", "glyph": "▤"},
    "cord": {"name": "Silverleaf cord", "desc": "Twisted fiber for weaving and binding.", "color": "#c9dcd2", "glyph": "∿"},
    "woven_cloth": {"name": "Woven cloth", "desc": "A strong weave made on a handloom.", "color": "#d9cdb4", "glyph": "▦"},
    "loom": {"name": "Handloom", "desc": "Weave silverleaf cord into cloth.", "placeable": True, "color": "#b4977c", "glyph": "▦"},
}

# Active seconds of watered growth, typical yield, and sale price.
CROPS = {
    "sunroot": {"name": "Sunroot", "desc": "A golden tuber that thrives in rich soil.",
                "color": "#e0a640", "glyph": "●", "seconds": 150, "yield": 3, "price": 3},
    "glassbean": {"name": "Glassbean", "desc": "Translucent pods. Their roots enrich the soil.",
                  "color": "#9fd4c0", "glyph": "◖", "seconds": 180, "yield": 3, "price": 3},
    "emberpepper": {"name": "Emberpepper", "desc": "A little pepper that keeps pests away.",
                    "color": "#d4513f", "glyph": "♦", "seconds": 210, "yield": 3, "price": 4},
    "moongrain": {"name": "Moongrain", "desc": "Pale grain that ripens slowly.",
                  "color": "#e6dcb8", "glyph": "⁂", "seconds": 280, "yield": 4, "price": 4},
}
for crop_id, crop in CROPS.items():
    ITEMS[crop_id] = {k: crop[k] for k in ("name", "desc", "color", "glyph")}
    seed_id = "seed_" + crop_id
    crop["seed"] = seed_id
    ITEMS[seed_id] = {"name": crop["name"] + " seed", "desc": "Plant in a garden, planter or greenhouse bed.",
                      "color": crop["color"], "glyph": "∘"}

MEALS = {
    "garden_stew": {"name": "Garden stew", "desc": "Sunroot and glassbeans simmered together.",
                    "needs": {"sunroot": 2, "glassbean": 1}, "skill": "foraging", "color": "#d59b53"},
    "emberpepper_hash": {"name": "Emberpepper hash", "desc": "Golden sunroot with a little emberpepper heat.",
                         "needs": {"sunroot": 1, "emberpepper": 1}, "skill": "restoration", "color": "#cf5d43"},
    "berry_porridge": {"name": "Berry porridge", "desc": "Moongrain porridge sweetened with amberfruit.",
                       "needs": {"moongrain": 2, "amberfruit": 1}, "skill": "crafting", "color": "#e3c984"},
}
for meal_id, meal in MEALS.items():
    meal.update(bonus=0.25, budget=20)
    ITEMS[meal_id] = {k: meal[k] for k in ("name", "desc", "color")}
    ITEMS[meal_id]["glyph"] = "◒"

# Footprints of placeable things in world units: width (local x) by depth (local z).
# "flat" things lie on the floor: they don't block walking and others can stand on them.
FOOTPRINTS = {
    "lantern": [14, 14], "planter": [60, 32], "bench": [78, 24], "feeder": [58, 28], "stall": [78, 34],
    "chair": [30, 30], "endtable": [30, 30], "rug": [120, 80, "flat"], "bookshelf": [72, 24],
    "pottedplant": [24, 24], "floorlamp": [22, 22], "bed": [70, 112], "fence": [58, 8], "loom": [78, 54],
}
# Where things may go: None means anywhere you can build.
PLACE_SCENES = {"planter": ["homestead"], "feeder": ["homestead"], "fence": ["homestead"],
                "bed": ["interior"], "rug": ["interior", "homestead"], "bookshelf": ["interior"]}
PAINTABLE = ["bench", "stall", "chair", "endtable", "rug", "bookshelf", "pottedplant", "floorlamp", "bed", "fence", "planter", "feeder"]
PAINT_COLORS = {
    "cream": "#efe4cc", "sage": "#8fae8b", "sky": "#7fa8c9", "rose": "#d68f8f", "mustard": "#d9b44a",
    "plum": "#8a6b9a", "charcoal": "#4a4f55", "rust": "#b5603e",
}
# Preset themes for the cottage: wall plaster, wainscot and a tint over the floorboards.
THEMES = {
    "homestead": {"name": "Homestead", "walls": "#fff6e6", "trim": "#a9774b", "floor": "#ffffff"},
    "seaside": {"name": "Seaside", "walls": "#e4efee", "trim": "#5f8fa0", "floor": "#f4f1ea"},
    "orchard": {"name": "Orchard", "walls": "#fbe7cc", "trim": "#b5603e", "floor": "#f2dcc0"},
    "meadow": {"name": "Meadow", "walls": "#eef2dc", "trim": "#6f8a52", "floor": "#fffaf0"},
    "starlight": {"name": "Starlight", "walls": "#dfe0f0", "trim": "#3e4a72", "floor": "#cbbcae"},
}
THEME_COST = {"paint": 3}

# Comfort points for things in a room; each extra of the same kind counts half as much.
COMFORT = {"rug": 3, "pottedplant": 2, "floorlamp": 2, "lantern": 1, "bookshelf": 2, "chair": 1,
           "endtable": 1, "bed": 2, "bench": 1}
COMFORT_TIERS = [(0, "Bare", 0.05), (4, "Cozy", 0.10), (9, "Homey", 0.20), (15, "Lovely", 0.30)]
# What a room can do follows what is installed in it.
CAPABILITIES = {"stove": "Cooking", "bed": "Rest", "bookshelf": "Reading", "chest": "Shared storage",
                "sideboard": "Storage", "floorlamp": "Evening light", "lantern": "Evening light"}

# Landscaping: what each kind of ground costs, per this many cells laid.
GROUND_CELL = 20
GROUND = {
    1: {"key": "path", "name": "Gravel path", "cost": None},
    2: {"key": "paving", "name": "Stone paving", "cost": ["stone", 3]},
    3: {"key": "flowers", "name": "Flower bed", "cost": ["fiber", 4]},
}

# Outbuildings are raised in stages. Anyone can give materials; each stage also takes work.
BLUEPRINTS = {
    "shed": {"name": "Tool shed", "size": [110, 80], "blurb": "Storage that you can keep for yourself or share.",
             "stages": [{"name": "Lay the footings", "needs": {"stone": 4}, "work": 2},
                        {"name": "Raise the frame", "needs": {"wood": 6}, "work": 3},
                        {"name": "Walls and roof", "needs": {"wood": 4, "fiber": 4, "alloy": 1}, "work": 3}]},
    "greenhouse": {"name": "Greenhouse", "size": [140, 90], "blurb": "Three growing beds that ripen faster and give more.",
                   "stages": [{"name": "Lay the footings", "needs": {"stone": 4}, "work": 2},
                              {"name": "Raise the frame", "needs": {"wood": 6, "alloy": 2}, "work": 3},
                              {"name": "Glaze the roof", "needs": {"alloy": 2, "fiber": 4}, "work": 3}]},
    "shelter": {"name": "Sailback shelter", "size": [120, 90], "blurb": "Rest with your companion here. New sailbacks find you sooner.",
                "stages": [{"name": "Set the posts", "needs": {"wood": 4}, "work": 2},
                           {"name": "Thatch the roof", "needs": {"wood": 4, "fiber": 4}, "work": 2},
                           {"name": "Lay the bedding", "needs": {"fiber": 3}, "work": 1}]},
    "pond": {"name": "Pond", "size": [130, 90], "blurb": "Dig out a pond, line it with stone and fill it from the pump.",
             "stages": [{"name": "Dig it out", "needs": {}, "work": 5},
                        {"name": "Line it with stones", "needs": {"stone": 5}, "work": 2},
                        {"name": "Fill it from the pump", "needs": {}, "work": 2, "requires": "pump"}]},
}
GREENHOUSE_BEDS = 3
SHED_SLOTS = 12

# ---------------------------------------------------------------------------
# Economy: colony tokens are earned and spent only in the game, never for real money or play time.
# ---------------------------------------------------------------------------

START_COINS = 20
# What the colony exchange pays for things, and what it charges for the few things it stocks.
EXCHANGE_SELL = {"wood": 2, "fiber": 2, "stone": 1, "amberfruit": 3, "alloy": 4, "seed": 2,
                 "lantern": 9, "planter": 9, "bench": 11, "feeder": 9, "stall": 12,
                 "chair": 4, "endtable": 5, "rug": 7, "bookshelf": 8, "pottedplant": 6, "floorlamp": 8,
                 "bed": 15, "fence": 2, "paint": 1}
EXCHANGE_BUY = {"seed": 6, "alloy": 10, "wood": 5, "fiber": 5, "stone": 4}
EXCHANGE_BUY.update({crop["seed"]: 4 for crop in CROPS.values()})
EXCHANGE_SELL.update({crop_id: crop["price"] for crop_id, crop in CROPS.items()})

TOOLS = {
    "hand": {"name": "Hand", "key": "1", "desc": "Walk, gather and interact."},
    "broom": {"name": "Broom", "key": "2", "desc": "Sweeps dust and cobwebs."},
    "scrub": {"name": "Scrub brush", "key": "3", "desc": "Mud, moss and stains. Better with water from a working pump."},
    "cloth": {"name": "Cloth", "key": "4", "desc": "Glass and fine surfaces."},
    "scraper": {"name": "Scraper", "key": "5", "desc": "Rust, flaking paint and old varnish."},
}
STARTING_TOOLS = ["hand", "broom", "scrub", "cloth"]
SERVICE_TOOLS = ("broom", "scrub", "cloth", "scraper")
TOOL_SERVICE = {
    "research": {"planks": 1, "cord": 1},
    "repair": {"fiber": 1},
    "reinforce": {"planks": 1, "woven_cloth": 1, "alloy": 1},
}

# How well each tool removes each kind of grime (per second of steady scrubbing).
TOOL_POWER = {
    "dust": {"broom": 1.0, "cloth": 0.55, "scrub": 0.45, "scraper": 0.15},
    "mud": {"scrub": 0.8, "broom": 0.22, "cloth": 0.25, "scraper": 0.35},
    "film": {"cloth": 1.0, "scrub": 0.35, "broom": 0.06, "scraper": 0.1},
    "cobweb": {"broom": 1.0, "cloth": 0.5, "scrub": 0.3, "scraper": 0.2},
    "moss": {"scrub": 0.9, "scraper": 0.7, "broom": 0.2, "cloth": 0.15},
    "rust": {"scraper": 1.0, "scrub": 0.18, "cloth": 0.04, "broom": 0.03},
    "varnish": {"scraper": 1.0, "scrub": 0.12, "cloth": 0.03, "broom": 0.0},
    "raw": {"finish": 1.0},
}
GRIME_NAMES = {
    "dust": "dust", "mud": "dried mud", "film": "grimy film", "cobweb": "cobwebs",
    "moss": "moss", "rust": "corrosion", "varnish": "old varnish", "raw": "bare wood",
}
BEST_TOOL = {g: max(p, key=p.get) for g, p in TOOL_POWER.items()}

RECIPES = {
    "planks": {"needs": {"wood": 1}, "skill": "crafting", "makes": 2},
    "cord": {"needs": {"fiber": 1}, "skill": "crafting", "makes": 2},
    "loom": {"needs": {"planks": 2, "cord": 1}, "skill": "crafting"},
    "woven_cloth": {"needs": {"cord": 2}, "skill": "crafting", "station": "loom"},
    "lantern": {"needs": {"alloy": 1, "fiber": 1, "stone": 1}, "skill": "crafting"},
    "planter": {"needs": {"wood": 3, "stone": 2}, "skill": "crafting"},
    "bench": {"needs": {"wood": 4, "fiber": 2}, "skill": "crafting"},
    "feeder": {"needs": {"wood": 3, "fiber": 2}, "skill": "crafting"},
    "comb": {"needs": {"wood": 1, "fiber": 1}, "skill": "crafting"},
    "stall": {"needs": {"wood": 4, "fiber": 3, "alloy": 1}, "skill": "crafting"},
    "chair": {"needs": {"wood": 2}, "skill": "crafting"},
    "endtable": {"needs": {"wood": 2, "stone": 1}, "skill": "crafting"},
    "rug": {"needs": {"fiber": 4}, "skill": "crafting"},
    "bookshelf": {"needs": {"wood": 4}, "skill": "crafting"},
    "pottedplant": {"needs": {"stone": 1, "fiber": 1, "seed": 1}, "skill": "crafting"},
    "floorlamp": {"needs": {"alloy": 1, "wood": 1, "fiber": 1}, "skill": "crafting"},
    "bed": {"needs": {"wood": 4, "fiber": 4}, "skill": "crafting"},
    "fence": {"needs": {"wood": 2}, "skill": "crafting", "makes": 2},
    "paint": {"needs": {"amberfruit": 1, "fiber": 1}, "skill": "crafting", "makes": 3},
}

REPAIRS = {
    "pump": {"needs": {"alloy": 2, "fiber": 1}, "surface": "pump_rust",
             "label": "water pump"},
    "workbench": {"needs": {"wood": 2}, "surface": "bench_grime", "label": "workbench"},
}

SKILLS = {
    "restoration": "Restoration",
    "foraging": "Foraging",
    "crafting": "Crafting",
    "husbandry": "Husbandry",
    "exploration": "Exploration",
    "trade": "Trading",
    "building": "Building",
}
# Titles emerge from real expertise; they are never chosen up front.
TITLES = {
    "restoration": ["Tidy hand", "Restorer", "Master restorer"],
    "foraging": ["Gatherer", "Forager", "Wild provisioner"],
    "crafting": ["Tinkerer", "Maker", "Artisan"],
    "husbandry": ["Animal friend", "Keeper", "Beast whisperer"],
    "exploration": ["Wanderer", "Pathfinder", "Naturalist"],
    "trade": ["Haggler", "Trader", "Merchant"],
    "building": ["Handy", "Builder", "Architect"],
}

BACKGROUNDS = {
    "restorer": {"name": "Restorer", "blurb": "You grew up fixing what others threw away.",
                 "xp": {"restoration": 40, "crafting": 15}},
    "naturalist": {"name": "Naturalist", "blurb": "Field notebooks, muddy boots and patience.",
                   "xp": {"husbandry": 30, "exploration": 25}},
    "engineer": {"name": "Engineer", "blurb": "Every machine is a puzzle that wants solving.",
                 "xp": {"crafting": 35, "restoration": 20}},
    "forager": {"name": "Forager", "blurb": "You know which fruit is sweet and which bites back.",
                "xp": {"foraging": 35, "exploration": 20}},
}

# Exclusive cosmetics unlocked by approved voluntary (optional) chores.
COSMETICS = [
    {"id": "scarf", "name": "Starlight scarf", "needs": 1},
    {"id": "hat", "name": "Wayfarer hat", "needs": 3},
    {"id": "glowmoth", "name": "Pet glowmoth", "needs": 6},
]

APPEARANCE_OPTIONS = {
    "gender": ["male", "female"],
    "face_preset": ["classic", "angular", "soft", "broad"],
    "skin": ["#f3d3b5", "#e0b08a", "#c38a62", "#94613f", "#6b4330"],
    "hair": ["#2b211c", "#5a3a26", "#9c5945", "#c9a063", "#e8dcc2", "#3d4e6b"],
    "style": ["short", "long", "curly", "long-curly", "bun", "cropped", "braid", "side-part", "tied-back", "coils", "wavy", "undercut", "shaved", "bald"],
    # eye colours: brown, dark brown, hazel, green, blue, grey
    "iris": ["#6a4a30", "#3e2a1e", "#8b6b3a", "#5f7b46", "#4c7896", "#7a8388"],
    "brows": ["soft", "straight", "arched", "angled", "bushy", "fine"],
    "expression": ["calm", "warm", "bright", "focused", "wry"],
    "stance": ["relaxed", "confident", "easygoing", "attentive"],
    # her makeup, each part chosen on its own
    "eyeshadow": ["none", "rose", "copper", "plum", "smoky"],
    "eyeliner": ["none", "fine", "bold", "winged"],
    "blush": ["none", "rose", "peach", "berry"],
    "lipstick": ["none", "rose", "coral", "berry", "red"],
    "facial_hair": ["none", "stubble", "mustache", "goatee", "short-beard", "full-beard"],
    "glasses": ["none", "round", "horn", "halfrim"],
    "freckles": ["none", "cheeks", "sunkissed"],
    "scar": ["none", "brow", "cheek", "chin", "bridge"],
    "lines": ["none", "laugh", "seasoned"],
    "jacket": ["#c9764a", "#4f7f86", "#6f8f5c", "#8a6aa8", "#c99a3e", "#b5545a", "#384c63", "#8c7a5b"],
    "top": ["field-jacket", "work-vest", "overshirt"],
    "trousers": ["work", "patched", "trail"],
    "boots": ["lace-up", "riding"],
}
APPEARANCE_SLIDERS = {
    "height": "Height", "build": "Build", "shoulders": "Shoulders", "hips": "Hips",
    "face_width": "Face width", "face_length": "Face length", "jaw": "Jaw width",
    "nose": "Nose profile", "nose_width": "Nose width", "eyes": "Eye spacing", "brow_height": "Brow height",
    "mouth_shape": "Mouth shape", "lip_thickness": "Lip thickness",
    "ear_position": "Ear position", "ear_shape": "Ear shape", "ear_size": "Ear size",
}
BODY_SLIDERS = ("height", "build", "shoulders", "hips")
# Before alpha 38 her makeup was one choice of four looks; a saved look keeps what it had, in parts.
LEGACY_MAKEUP = {
    "soft-rose": {"eyeshadow": "rose", "eyeliner": "fine", "blush": "rose", "lipstick": "rose"},
    "copper": {"eyeshadow": "copper", "eyeliner": "fine", "blush": "peach", "lipstick": "coral"},
    "berry": {"eyeshadow": "plum", "eyeliner": "fine", "blush": "berry", "lipstick": "berry"},
    "smoky": {"eyeshadow": "smoky", "eyeliner": "bold", "blush": "rose", "lipstick": "rose"},
}
DEFAULT_APPEARANCE = {"gender": "male", "face_preset": "classic", "skin": "#e0b08a", "hair": "#5a3a26", "style": "short", "iris": "#6a4a30",
                      "brows": "soft", "expression": "calm", "stance": "relaxed", "eyeshadow": "none", "eyeliner": "none", "blush": "none", "lipstick": "none",
                      "facial_hair": "none", "glasses": "none", "freckles": "none", "scar": "none", "lines": "none", "jacket": "#c9764a",
                      "top": "field-jacket", "trousers": "work", "boots": "lace-up", "cosmetic": "",
                      **dict.fromkeys(APPEARANCE_SLIDERS, 50)}

# ---------------------------------------------------------------------------
# Scenes
# ---------------------------------------------------------------------------

SCENES = {
    "homestead": {
        # A 3D diorama: coordinates are a top-down ground map (x east, y south), 40 units = 1 metre.
        "name": "The Homestead", "view": "iso3d", "size": [1000, 800],
        "image": "/art/homestead.webp", "imageAnchorY": 1.0,
        "outdoor": True, "ground": "grass",
        "walk": [[20, 60], [990, 60], [990, 780], [20, 780]],
        "obstacles": [
            [[180, 120], [460, 120], [460, 338], [180, 338]],      # cottage
            [[505, 190], [675, 190], [675, 275], [505, 275]],      # solar array
            [[678, 398], [722, 398], [722, 442], [678, 442]],      # pump
            [[174, 497], [286, 497], [286, 543], [174, 543]],      # workbench
            [[772, 596], [884, 596], [884, 694], [772, 694]],      # salvage pile
            [[92, 628], [132, 628], [132, 668], [92, 668]],        # old umbrella tree
            [[945, 383], [965, 383], [965, 403], [945, 403]],      # signpost
            [[852, 372], [890, 372], [890, 410], [852, 410]],      # colony exchange kiosk
        ],
        "camera": [140, 860, 160, 700],
        "depth": [[0, 1.0], [800, 1.0]],
        "spawn": [560, 470],
    },
    "interior": {
        # The cottage room as a cutaway set: inside x 40..520, z 40..380, walls 14 thick, 168 high.
        "name": "The Cottage", "view": "iso3d", "size": [560, 440],
        "image": "/art/inside.webp", "imageAnchorY": 0.5,
        "outdoor": False, "ground": "wood",
        "walk": [[54, 54], [506, 54], [506, 366], [302, 366], [302, 412], [258, 412], [258, 366], [54, 366]],
        "obstacles": [
            [[206, 40], [354, 40], [354, 90], [206, 90]],          # sideboard
            [[446, 40], [520, 40], [520, 100], [446, 100]],        # stove
            [[40, 236], [70, 236], [70, 344], [40, 344]],          # shelves
            [[402, 206], [490, 206], [490, 284], [402, 284]],      # table and stools
            [[452, 318], [506, 318], [506, 364], [452, 364]],      # family chest
        ],
        "room": {"x0": 40, "x1": 520, "z0": 40, "z1": 380, "h": 168, "t": 14},
        "camera": [220, 340, 170, 260],
        "depth": [[0, 1.0], [440, 1.0]],
        "spawn": [280, 300],
    },
    "fernwild": {
        "name": "The Fernwild", "view": "iso3d", "size": [1000, 800],
        "image": "/art/illustrated-fernwild.jpg", "imageAnchorY": 0.5,
        "outdoor": True, "ground": "grass",
        "walk": [[40, 170], [260, 110], [520, 90], [760, 110], [940, 160], [985, 300], [985, 400], [905, 452],
                 [830, 508], [752, 584], [694, 664], [652, 770], [300, 770], [90, 712], [30, 580], [10, 510],
                 [10, 392], [40, 300]],
        "obstacles": [
            [[118, 168], [192, 168], [192, 236], [118, 236]],      # the old twisted tree
            [[838, 188], [882, 188], [882, 232], [838, 232]],      # giant mushroom
            [[280, 670], [320, 670], [320, 710], [280, 710]],      # giant mushroom
            [[390, 158], [454, 158], [454, 206], [390, 206]],      # mossy boulder
            [[306, 310], [354, 310], [354, 350], [306, 350]],      # amber bush 1
            [[676, 400], [724, 400], [724, 440], [676, 440]],      # amber bush 2
        ],
        # the brook along the south-east edge (centre line, for drawing; it lies outside the walk area)
        "stream": [[1100, 400], [960, 470], [870, 540], [790, 620], [730, 710], [700, 860]],
        "camera": [170, 830, 200, 640],
        "depth": [[0, 1.0], [800, 1.0]],
        "spawn": [480, 450],
    },
}

EXITS = [
    {"id": "to_fernwild", "scene": "homestead", "rect": [955, 410, 1000, 520], "to": "fernwild",
     "arrive": [70, 450], "label": "To the Fernwild", "anchor": [972, 465], "pill": [955, 92, 393]},
    {"id": "cottage_door", "scene": "homestead", "rect": [295, 338, 345, 372], "to": "interior",
     "arrive": [280, 340], "label": "Enter the cottage", "anchor": [320, 362], "pill": [320, 112, 334]},
    {"id": "cottage_out", "scene": "interior", "rect": [256, 392, 304, 420], "to": "homestead",
     "arrive": [320, 392], "label": "Step outside", "anchor": [280, 372], "pill": [280, 112, 388]},
    {"id": "to_homestead", "scene": "fernwild", "rect": [0, 392, 24, 510], "to": "homestead",
     "arrive": [925, 465], "label": "Back to the homestead", "anchor": [34, 450], "pill": [36, 92, 396]},
]

# Interactable objects: anchor is where the player stands to use them.
OBJECTS = {
    "pump": {"scene": "homestead", "anchor": [700, 476], "name": "Water pump"},
    "workbench": {"scene": "homestead", "anchor": [230, 582], "name": "Workbench"},
    "solar": {"scene": "homestead", "anchor": [590, 306], "name": "Solar array"},
    "salvage": {"scene": "homestead", "anchor": [748, 645], "name": "Colony salvage"},
    "sideboard": {"scene": "interior", "anchor": [280, 112], "name": "Old sideboard"},
    "stove": {"scene": "interior", "anchor": [483, 129], "name": "Cottage stove"},
    "floorboard": {"scene": "interior", "anchor": [118, 232], "pos": [94, 206], "name": "Loose floorboard"},
    "exchange": {"scene": "homestead", "anchor": [870, 438], "pos": [871, 391], "name": "Colony exchange"},
    "chest": {"scene": "interior", "anchor": [428, 342], "pos": [479, 341], "name": "Family chest"},
}

# Gatherable resource nodes. Regrowth is counted in active planetary seconds,
# so nothing changes while the household is away.
NODES = {
    "salvage": {"scene": "homestead", "pos": [826, 645], "kind": "salvage", "gives": {"alloy": 1},
                "regrow": 75, "skill": "foraging", "label": "Search the salvage"},
    "amber1": {"scene": "fernwild", "pos": [330, 330], "kind": "amberbush", "gives": {"amberfruit": 2},
               "regrow": 110, "skill": "foraging", "label": "Pick amberfruit"},
    "amber2": {"scene": "fernwild", "pos": [700, 420], "kind": "amberbush", "gives": {"amberfruit": 2},
               "regrow": 110, "skill": "foraging", "label": "Pick amberfruit"},
    "fern1": {"scene": "fernwild", "pos": [200, 560], "kind": "fern", "gives": {"fiber": 2},
              "regrow": 80, "skill": "foraging", "label": "Cut silverleaf"},
    "fern2": {"scene": "fernwild", "pos": [580, 200], "kind": "fern", "gives": {"fiber": 1},
              "regrow": 80, "skill": "foraging", "label": "Cut silverleaf"},
    "fern3": {"scene": "fernwild", "pos": [880, 320], "kind": "fern", "gives": {"fiber": 2},
              "regrow": 80, "skill": "foraging", "label": "Cut silverleaf"},
    "stone1": {"scene": "fernwild", "pos": [770, 560], "kind": "stones", "gives": {"stone": 1},
               "regrow": 120, "skill": "foraging", "label": "Collect river stones"},
    "stone2": {"scene": "fernwild", "pos": [890, 448], "kind": "stones", "gives": {"stone": 1},
               "regrow": 120, "skill": "foraging", "label": "Collect river stones"},
    "branch1": {"scene": "fernwild", "pos": [520, 540], "kind": "branches", "gives": {"wood": 2},
                "regrow": 100, "skill": "foraging", "label": "Gather spindlewood"},
    "branch2": {"scene": "fernwild", "pos": [130, 390], "kind": "branches", "gives": {"wood": 2},
                "regrow": 100, "skill": "foraging", "label": "Gather spindlewood"},
}

# One-time finds in the salvage pile, in order, on specific searches.
SALVAGE_FINDS = {1: "scraper", 4: "okafor2", 7: "seedtin"}

LORE = {
    "okafor1": {
        "title": "Logbook, page 14",
        "text": "Year 3, late rains. The sailbacks came right up to the porch tonight. Ada fed the big gold "
                "one from her hand and it hummed like a kettle. If we ever leave, someone should know: "
                "they are gentle if you are patient. Stand still. Let them decide. — M. Okafor",
    },
    "okafor2": {
        "title": "Logbook, page 22",
        "text": "The array keeps silting over with that fine yellow pollen. Clean panels, warm house. "
                "The pump gasket has gone again; I wrapped it in silverleaf cord and it held a season.",
    },
    "okafor3": {
        "title": "Logbook, page 31",
        "text": "We are moving down to the Glasswater settlement to be near the new school. We leave the "
                "house in good hands, whoever you are. Keep the lamp lit. The planet is kinder than it looks.",
    },
}

DISCOVERIES = {
    "sailback": {"name": "Sailback", "kind": "species",
                 "text": "A gentle grazer whose translucent dorsal sail flushes with colour as its mood changes."},
    "glowmoth": {"name": "Glowmoth", "kind": "species",
                 "text": "Night-flying moths whose wings store sunlight and give it back after dusk."},
    "fernwild": {"name": "The Fernwild", "kind": "place",
                 "text": "A sheltered valley of spindlewood, silverleaf ferns and amberfruit."},
    "floorboard": {"name": "The loose floorboard", "kind": "find",
                   "text": "A hiding place under the cottage floor, left by the Okafor family."},
    "seedtin": {"name": "The Okafors' seed tin", "kind": "find",
                "text": "A dented tin of amberfruit seeds, labelled in a child's handwriting."},
    "carving": {"name": "Carved names", "kind": "find",
                "text": "Inside the sideboard drawer: 'M., T., Ada & Kofi Okafor, Year 1'."},
    "theme": {"name": "A home of your own", "kind": "milestone",
              "text": "The cottage stopped being the Okafors' and started being yours: new colours on old walls."},
    "firstbuild": {"name": "The first outbuilding", "kind": "milestone",
                   "text": "Footings, frame and roof, raised by the family together. The homestead is growing."},
}

# ---------------------------------------------------------------------------
# Creatures
# ---------------------------------------------------------------------------

SPECIES = {
    "sailback": {
        "name": "Sailback",
        "food": {"amberfruit": 1.0, "fiber": 0.25},
        "home": "fernwild",
        "range": [540, 440, 330, 230],         # centre x, centre y, radius x, radius y
    }
}

COMPANION_CARE = {"reach": 140, "shelterReach": 115, "restReach": 90,
                  "feedBelow": 0.85, "napBelow": 0.95, "feederReach": 75, "feederFullness": 0.45}

WILD_CREATURES = {
    "sb_gold": {"species": "sailback", "traits": {"curiosity": 0.8, "boldness": 0.62, "appetite": 0.6},
                "markings": "gold", "pos": [560, 470]},
    "sb_silver": {"species": "sailback", "traits": {"curiosity": 0.55, "boldness": 0.3, "appetite": 0.75},
                  "markings": "silver", "pos": [760, 445]},
    "sb_indigo": {"species": "sailback", "traits": {"curiosity": 0.68, "boldness": 0.82, "appetite": 0.5},
                  "markings": "indigo", "pos": [420, 540]},
}

TRUST_BOND = 75          # trust needed before a sailback will bond
BOND_HAND_FEEDS = 2      # and it must have eaten from your hand this many times
OBSERVE_TRUST_CAP = 32   # patience alone earns this much trust
TOSS_TRUST_CAP = 55      # tossed food earns up to this much
COMMANDS = ["follow", "stay", "come"]

# ---------------------------------------------------------------------------
# Grime surfaces
# ---------------------------------------------------------------------------

def _arch(x0, x1, y_side, y_top, y_bottom, steps=10):
    """Polygon for an arched window: straight sides with an elliptical top."""
    cx, rx = (x0 + x1) / 2, (x1 - x0) / 2
    pts = [[x0, y_bottom], [x0, y_side]]
    for i in range(1, steps):
        a = math.pi - math.pi * i / steps
        pts.append([round(cx + rx * math.cos(a), 1), round(y_side - (y_side - y_top) * math.sin(a), 1)])
    pts += [[x1, y_side], [x1, y_bottom]]
    return pts


FLOOR = [[40, 40], [520, 40], [520, 380], [40, 380]]      # the cottage floor, in room coordinates
SIDEBOARD_CLOSEUP = [[150, 135], [650, 135], [660, 170], [640, 172], [640, 430],
                     [160, 430], [160, 172], [140, 170]]

SURFACES = {
    # --- homestead (3D decals: polygons are in each decal's own flat frame, in world units)
    "solar_dust": {"scene": "homestead", "grime": "dust", "cell": 4, "pattern": "even", "view3d": True,
                   "poly": [[0, 0], [160, 0], [160, 70], [0, 70]],
                   "label": "solar panels", "stand": {"mode": "normal"}, "object": "solar"},
    "cottage_moss": {"scene": "homestead", "grime": "moss", "cell": 4, "pattern": "creep", "view3d": True,
                     "poly": [[0, 0], [92, 0], [92, 46], [0, 46]],
                     "label": "cottage wall", "stand": {"mode": "normal"}},
    "cottage_moss2": {"scene": "homestead", "grime": "moss", "cell": 4, "pattern": "creep", "view3d": True,
                      "poly": [[0, 0], [92, 0], [92, 46], [0, 46]],
                      "label": "cottage wall", "stand": {"mode": "normal"}},
    "pump_rust": {"scene": "homestead", "grime": "rust", "cell": 3, "pattern": "patches_heavy", "view3d": True,
                  "poly": [[0, 0], [117, 0], [117, 54], [0, 54]],
                  "label": "pump housing", "stand": {"mode": "normal"}, "object": "pump"},
    "bench_grime": {"scene": "homestead", "grime": "mud", "cell": 4, "pattern": "even", "view3d": True,
                    "poly": [[0, 0], [124, 0], [124, 44], [0, 44]],
                    "label": "workbench", "stand": {"mode": "normal"}, "object": "workbench"},
    # --- cottage interior (3D decals; the floor uses room coordinates, the rest their own flat frames)
    "floor_dust": {"scene": "interior", "grime": "dust", "cell": 10, "pattern": "floor_dust", "view3d": True,
                   "poly": FLOOR, "label": "floor", "stand": {"mode": "floor"}, "floor": True},
    "floor_mud": {"scene": "interior", "grime": "mud", "cell": 6, "pattern": "tracks", "view3d": True,
                  "poly": FLOOR, "label": "muddy floor", "stand": {"mode": "floor"}, "floor": True},
    "win_center": {"scene": "interior", "grime": "film", "cell": 5, "pattern": "film", "view3d": True,
                   "poly": _arch(0, 200, 34, 0, 90), "label": "great window", "stand": {"mode": "normal"}},
    "win_left": {"scene": "interior", "grime": "film", "cell": 4, "pattern": "film", "view3d": True,
                 "poly": _arch(0, 84, 30, 0, 80), "label": "west window", "stand": {"mode": "normal"}},
    "win_right": {"scene": "interior", "grime": "film", "cell": 4, "pattern": "film", "view3d": True,
                  "poly": _arch(0, 76, 28, 0, 80), "label": "east window", "stand": {"mode": "normal"}},
    "web_left": {"scene": "interior", "grime": "cobweb", "cell": 4, "pattern": "web_corner", "view3d": True,
                 "poly": [[0, 0], [100, 0], [78, 50], [50, 92], [22, 50]],
                 "label": "cobwebs", "stand": {"mode": "normal"}},
    "web_right": {"scene": "interior", "grime": "cobweb", "cell": 4, "pattern": "web_corner", "view3d": True,
                  "poly": [[0, 0], [100, 0], [78, 50], [50, 92], [22, 50]],
                  "label": "cobwebs", "stand": {"mode": "normal"}},
    "sideboard_dust": {"scene": "interior", "grime": "dust", "cell": 4, "pattern": "even", "view3d": True,
                       "poly": [[0, 0], [136, 0], [136, 40], [0, 40]],
                       "label": "sideboard", "stand": {"mode": "normal"}, "object": "sideboard"},
    # --- sideboard close-up workshop (800 x 500 space), worked top layer first
    "sb_grime": {"scene": "workshop", "grime": "film", "cell": 8, "pattern": "even",
                 "poly": SIDEBOARD_CLOSEUP, "label": "sideboard grime", "stage": 1},
    "sb_varnish": {"scene": "workshop", "grime": "varnish", "cell": 8, "pattern": "varnish",
                   "poly": SIDEBOARD_CLOSEUP, "label": "old varnish", "stage": 2, "under": "sb_grime"},
    "sb_raw": {"scene": "workshop", "grime": "raw", "cell": 8, "pattern": "full",
               "poly": SIDEBOARD_CLOSEUP, "label": "bare wood", "stage": 3, "under": "sb_varnish"},
}

DONE_FRACTION = 0.08     # a surface counts as clean once <= 8% of its grime remains
FINISHES = {"natural": "#c99a63", "sage": "#8fae95", "amber": "#d49a4a", "slate": "#6f8294"}

# Mapping from surface to the household milestone it completes.
SURFACE_MILESTONES = {
    "solar_dust": "The solar array is clean. Power flows to the homestead again.",
    "win_center": "The great window is clear. Sunlight floods the cottage.",
}


# ---------------------------------------------------------------------------
# Deterministic initial grime
# ---------------------------------------------------------------------------

def _hash(ix, iy, seed):
    n = (ix * 374761393 + iy * 668265263 + seed * 2147483647) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0


def _noise(x, y, seed):
    ix, iy = math.floor(x), math.floor(y)
    fx, fy = x - ix, y - iy
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a, b = _hash(ix, iy, seed), _hash(ix + 1, iy, seed)
    c, d = _hash(ix, iy + 1, seed), _hash(ix + 1, iy + 1, seed)
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy


def fbm(x, y, seed, octaves=4):
    total, amp, freq, norm = 0.0, 0.5, 1.0, 0.0
    for o in range(octaves):
        total += amp * _noise(x * freq, y * freq, seed + o * 31)
        norm += amp
        amp *= 0.5
        freq *= 2.0
    return total / norm


def point_in_poly(x, y, poly):
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-9) + xi:
            inside = not inside
        j = i
    return inside


def surface_grid(sid):
    s = SURFACES[sid]
    xs = [p[0] for p in s["poly"]]
    ys = [p[1] for p in s["poly"]]
    x0, y0 = math.floor(min(xs)), math.floor(min(ys))
    cs = s["cell"]
    w = math.ceil((max(xs) - x0) / cs)
    h = math.ceil((max(ys) - y0) / cs)
    return x0, y0, w, h, cs


def _track_points():
    """Footprints from the cottage door across the floor to the sideboard, and a fainter trail west."""
    pts = []
    path = [(280, 392), (272, 330), (262, 262), (270, 190), (280, 120)]
    side = 1
    for (ax, ay), (bx, by) in zip(path, path[1:]):
        seg = math.hypot(bx - ax, by - ay)
        n = max(1, int(seg / 24))
        for i in range(n):
            t = i / n
            x, y = ax + (bx - ax) * t, ay + (by - ay) * t
            pts.append((x + side * 7, y, 0.72))
            side = -side
    # a second, fainter trail heading to the west window
    for i in range(9):
        t = i / 9
        x, y = 262 - 150 * t, 300 - 120 * t
        pts.append((x + (1 if i % 2 else -1) * 7, y, 0.62))
    return pts


def initial_cells(sid):
    """Initial dirt for a surface as a bytes object (one byte per cell)."""
    s = SURFACES[sid]
    x0, y0, w, h, cs = surface_grid(sid)
    pattern = s["pattern"]
    seed = sum(ord(c) for c in sid)
    poly = s["poly"]
    tracks = _track_points() if pattern == "tracks" else []
    out = bytearray(w * h)
    for j in range(h):
        for i in range(w):
            x, y = x0 + (i + 0.5) * cs, y0 + (j + 0.5) * cs
            if not point_in_poly(x, y, poly):
                continue
            n = fbm(x / 60.0, y / 60.0, seed)
            v = 0.0
            if pattern in ("even", "full"):
                v = 0.78 + (n - 0.5) * 0.5 if pattern == "even" else 1.0
            elif pattern == "patches":
                ground = max(0.0, (y - (y0 + 10)) / 50.0)
                v = max(0.0, (n - 0.42) * 3.2) + ground * 0.35 * n
            elif pattern == "creep":
                # moss climbing the wall from the ground: thick at the foot, ragged fingers higher up
                rise = (y - y0) / max(1.0, h * cs)
                v = 0.15 + rise * 1.05 + (n - 0.5) * 1.1
                v = 0.0 if v < 0.32 else min(1.0, v)
            elif pattern == "patches_heavy":
                v = 0.45 + max(0.0, (n - 0.3) * 1.6)
            elif pattern == "floor_dust":
                # heavier along the walls and in the corners, lighter on the line people walked
                wall = min(x - 40, 520 - x, y - 40, 380 - y)
                edge = max(0.0, 1 - wall / 70.0)
                v = 0.4 + 0.36 * edge + (n - 0.5) * 0.42
                v -= 0.16 * math.exp(-((x - 272) ** 2) / 2600.0)
            elif pattern == "tracks":
                for tx, ty, d in tracks:
                    dx, dy = (x - tx) / (7.5 * d), (y - ty) / (12 * d)
                    r = dx * dx + dy * dy
                    if r < 1.0:
                        v = max(v, (1.0 - r * 0.6) * (0.75 + 0.25 * n) * (d / 0.72))
                # a smear of mud just inside the door
                r = ((x - 280) / 56.0) ** 2 + ((y - 366) / 18.0) ** 2
                if r < 1:
                    v = max(v, (1 - r) * (0.7 + 0.5 * n))
            elif pattern == "film":
                streak = fbm(x / 9.0, y / 90.0, seed + 7)
                v = 0.62 + (n - 0.5) * 0.45 + (streak - 0.5) * 0.5 + max(0, (y - y0) / 400.0)
            elif pattern == "varnish":
                v = 0.85 + (n - 0.5) * 0.3
            elif pattern == "web_corner":
                # a web strung across the corner: radial strands and rings from the top middle
                cx = x0 + w * cs / 2
                d = math.hypot(x - cx, y - y0) / 96.0
                ang = math.atan2(y - y0, x - cx)
                strands = 0.5 + 0.5 * math.cos(ang * 16)
                rings = 0.5 + 0.5 * math.cos(d * 38)
                v = min(1.0, max(0.0, 1.15 - d) * (0.55 + 0.45 * strands + 0.3 * rings))
            elif pattern in ("web_left", "web_right"):
                cx = x0 if pattern == "web_left" else x0 + w * cs
                d = math.hypot(x - cx, y - y0) / 110.0
                strands = 0.5 + 0.5 * math.cos(math.atan2(y - y0, x - cx) * 14)
                v = max(0.0, 1.0 - d) * (0.55 + 0.45 * strands)
            out[j * w + i] = max(0, min(255, int(v * 255)))
    return bytes(out)


def encode_cells(data):
    return base64.b64encode(data).decode("ascii")


def decode_cells(text):
    return bytearray(base64.b64decode(text.encode("ascii")))


LAYOUT_VERSION = 3   # bump when scene geometry changes; old saves are migrated on load


def client_content():
    """Everything the browser needs to draw and validate scenes locally."""
    surfaces = {}
    for sid, s in SURFACES.items():
        x0, y0, w, h, cs = surface_grid(sid)
        surfaces[sid] = {**s, "x0": x0, "y0": y0, "w": w, "h": h}
    return {
        "items": ITEMS, "tools": TOOLS, "toolPower": TOOL_POWER, "toolService": TOOL_SERVICE, "grimeNames": GRIME_NAMES,
        "bestTool": BEST_TOOL, "recipes": RECIPES, "meals": MEALS, "repairs": REPAIRS, "skills": SKILLS,
        "titles": TITLES, "backgrounds": BACKGROUNDS, "cosmetics": COSMETICS,
        "appearance": APPEARANCE_OPTIONS, "scenes": SCENES, "exits": EXITS, "objects": OBJECTS,
        "nodes": NODES, "surfaces": surfaces, "lore": LORE, "discoveries": DISCOVERIES,
        "species": SPECIES, "wild": WILD_CREATURES, "finishes": FINISHES, "companionCare": COMPANION_CARE,
        "trustBond": TRUST_BOND, "bondFeeds": BOND_HAND_FEEDS, "commands": COMMANDS,
        "doneFraction": DONE_FRACTION, "exchangeSell": EXCHANGE_SELL, "exchangeBuy": EXCHANGE_BUY,
        "footprints": FOOTPRINTS, "placeScenes": PLACE_SCENES, "paintable": PAINTABLE, "paintColors": PAINT_COLORS,
        "themes": THEMES, "themeCost": THEME_COST, "comfort": COMFORT, "comfortTiers": COMFORT_TIERS,
        "capabilities": CAPABILITIES, "groundCell": GROUND_CELL, "ground": GROUND, "blueprints": BLUEPRINTS,
        "greenhouseBeds": GREENHOUSE_BEDS, "crops": CROPS,
    }
