import { APPROVED_PAGE, batchesOf, type GamesApi, type SaveResult, type SendResult } from '@/lib/games/api';
import { ALL_BOARDS, chapterId, checkBoard, checkSubject, pad2, SUBJECTS, topicId } from '@/lib/games/details';
import { sameName } from '@/lib/games/catalog';
import { format } from '@/lib/games/format';
import SAMPLE_JSON from './games-sample-chapters.json?raw';
import { endFor, endOfDay, indiaDayOf, roundOf } from '@/lib/games/target';
import { TOPIC_QUESTIONS_MAX, type AdminList, type Bank, type BankQuestion, type Batch, type ClaimResult, type ListChange, type ListChapter, type ListSave, type Person, type QuestionEdit, type RoleCheck, type ReviewerDetails, type Target, type TargetPeriod, type TargetUnit, type TeamActivity, type Row, type SavedChapter, type Status } from '@/lib/games/rows';

/* The games pages in dummy mode (D75): an in-memory stand-in for the `games` schema, with no sign-in. It keeps the
   same rules as the database: who may do what, duplicates skipped, questions numbered within their topic and never
   renumbered, a rejected question just staying rejected (it can be sent again as new), batch IDs by the day. Test builds only, reached solely
   through the PREVIEW_TOOLS-gated lazy import in pages/Games.tsx.

   Every question and name below is made up for the preview; none is copied from a real paper. */

/** The dummy "you". Which role you have is switched from the dummy banner. */
export const DUMMY_ME = { email: 'you@example.com', name: 'You (dummy)' };

/** `demo`: one of the made-up starting questions. They never hold a topic: a file's own topics take its place (see `usedBy`). */
interface FakeQuestion extends BankQuestion { teacherEmail: string; reviewedBy: string | null; demo?: boolean }
interface FakeTarget { unit: TargetUnit; amount: number; period: TargetPeriod; startsAt: string; endsAt: string; setBy: string }
/** Dummy mode only: decisions the made-up people made before the page was opened, kept as counts and never as questions (so
 * Try the games and the tabs are unchanged); they fill the Team page's target bars and its table. */
interface PastDecision { by: string; batch: string; status: 'approved' | 'rejected'; at: string }
interface State { team: Person[]; batches: Batch[]; questions: FakeQuestion[]; catalog: ListChapter[]; log: ListChange[]; target: FakeTarget | null; past: PastDecision[];
  /** The team's most batches a day, and what was set for one member alone (games.day_limit, games.member_target). */
  dayLimit: number | null; own: Record<string, OwnTarget> }
interface OwnTarget { amount: number | null; max: number | null; resetAt: string | null }

const MODERATOR = { email: 'asha.rao@example.com', name: 'Asha Rao' };
const HOD = { email: 'vikram.singh@example.com', name: 'Vikram Singh' };
const ROHAN = { email: 'rohan.mehta@example.com', name: 'Rohan Mehta' };
const PRIYA = { email: 'priya.das@example.com', name: 'Priya Das' };
const MEERA = { email: 'meera.iyer@example.com', name: 'Meera Iyer' };
const KABIR = { email: 'kabir.shah@example.com', name: 'Kabir Shah' };

/** More members for the dummy page only, so the leaderboard and the Team page look like a real week (26 December 2026). */
const MORE = [
  { email: 'ananya.bose@example.com', name: 'Ananya Bose' },
  { email: 'arjun.sen@example.com', name: 'Arjun Sen' },
  { email: 'ishaan.roy@example.com', name: 'Ishaan Roy' },
  { email: 'sana.khan@example.com', name: 'Sana Khan' },
  { email: 'kavya.nair@example.com', name: 'Kavya Nair' },
  { email: 'dev.malhotra@example.com', name: 'Dev Malhotra' },
  { email: 'riya.ghosh@example.com', name: 'Riya Ghosh' },
  { email: 'aditya.kumar@example.com', name: 'Aditya Kumar' },
];
const [ANANYA, ARJUN, ISHAAN, SANA, KAVYA, DEV, RIYA, ADITYA] = MORE;

/**
 * Every case of the target and the leaderboard in dummy mode (6 batches a week, started two days ago). Batches hold 200 to
 * 375 questions, as big as the live site's (thousands a week), so the board, ranked by questions, differs from a count of batches:
 * Rohan first and past the target (14 batches, 4,200 questions), Priya close behind with fewer batches (11, 4,125), Arjun with
 * more batches than Ananya but fewer questions (12 and 2,700 against 9 and 3,150), Ishaan and Sana tied on the target (6, 1,800
 * each, one shared place), the rest part of the way, You (dummy) behind Dev, and Kabir, new this week, at 0. Each also
 * has older batches from before the start, which count in the Team table's "all time".
 */
function pastDecisions(): PastDecision[] {
  const plan: [email: string, inWindow: number, perBatch: number, before: number][] = [
    [ROHAN.email, 14, 300, 6], [PRIYA.email, 11, 375, 4], [ANANYA.email, 9, 350, 3], [ARJUN.email, 12, 225, 5], [MEERA.email, 7, 325, 2],
    [ISHAAN.email, 6, 300, 2], [SANA.email, 6, 300, 1], [KAVYA.email, 5, 250, 2], [DEV.email, 4, 275, 1], [RIYA.email, 3, 250, 0],
    [ADITYA.email, 1, 200, 0], [KABIR.email, 0, 0, 0], [DUMMY_ME.email, 4, 250, 3],
  ];
  const out: PastDecision[] = [];
  for (const [by, inWindow, perBatch, before] of plan) {
    const who = by.split('@')[0];
    for (let b = 0; b < inWindow + before; b++) {
      // in the window: spread over the last 46 hours; before it: 8 days ago and earlier, outside the table's last 7 days
      const at = b < inWindow ? hoursAgo(1 + (45 * b) / Math.max(1, inWindow - 1)) : hoursAgo(24 * (8 + 2 * (b - inWindow)));
      for (let q = 0; q < (perBatch || 5); q++) out.push({ by, batch: `PAST-${who}-${b + 1}`, status: q === 0 && b % 3 === 1 ? 'rejected' : 'approved', at });
    }
  }
  return out;
}

/** Approved: what "Try the games" plays with. Every question has each version the games use, as the prompt asks. */
const APPROVED_HEAT = `Board: CBSE
Class: 7
Subject: Science
Chapter 4: Heat

Topic 1: Hot and Cold

Q: Device used to measure how hot or cold something is
A: Thermometer
Fill: A ___ is used to measure how hot or cold something is.
Wrong: Barometer; Speedometer; Hygrometer
Level: easy

Q: Scale of temperature on the thermometers we use every day in India
A: Celsius
Fill: The thermometers we use every day measure temperature in degrees ___.
Wrong: Fahrenheit; Kelvin; Rankine
Level: easy

Q: Normal temperature of the human body, in degrees Celsius
A: 37
Fill: The normal temperature of the human body is ___ degrees Celsius.
Wrong: 35; 40; 98.6
Level: medium

Q: Thermometer that a doctor uses to check for fever
A: Clinical thermometer
Fill: A doctor checks for fever with a ___.
Wrong: Laboratory thermometer; Maximum-minimum thermometer; Barometer
Level: medium

Q: Thermometer used to measure the temperature of objects other than the human body
A: Laboratory thermometer
Fill: In an experiment, the temperature of hot water is measured with a ___.
Wrong: Clinical thermometer; Barometer; Anemometer
Level: medium

Q: Range of a clinical thermometer, in degrees Celsius
A: 35 to 42
Also: 35-42
Fill: A clinical thermometer reads temperatures from ___ degrees Celsius.
Wrong: 0 to 100; -10 to 110; 30 to 50
Level: hard

Q: Mercury is used in thermometers because it expands evenly when heated
A: True
Level: easy

Topic 2: Transfer of Heat

Q: Transfer of heat through a solid from its hotter end to its colder end
A: Conduction
Fill: Heat travels along a metal spoon kept in hot tea by ___.
Wrong: Convection; Radiation; Evaporation
Level: medium

Q: Transfer of heat by the movement of a heated liquid or gas
A: Convection
Fill: Water in a pan heats up all through by ___ currents.
Wrong: Conduction; Radiation; Condensation
Level: medium

Q: Transfer of heat that needs no material to travel through
A: Radiation
Fill: Heat from the Sun reaches the Earth by ___.
Wrong: Conduction; Convection; Reflection
Level: medium

Q: Material that lets heat pass through it easily
A: Conductor
Also: Good conductor
Fill: A material such as copper, which lets heat pass through it easily, is called a ___.
Wrong: Insulator; Magnet; Reflector
Level: easy

Q: Material that does not let heat pass through it easily
A: Insulator
Also: Poor conductor
Fill: Pan handles are made of wood or plastic because each is an ___ of heat.
Wrong: Conductor; Magnet; Mirror
Level: easy

Q: Colour of clothes that takes in the most heat from the Sun
A: Black
Also: Dark
Fill: In summer we avoid ___ clothes because they take in the most heat from the Sun.
Wrong: White; Yellow; Light blue
Level: easy

Q: Woollen clothes keep us warm because of what is trapped between their fibres
A: Air
Fill: Woollen clothes keep us warm because the ___ trapped between their fibres is a poor conductor of heat.
Wrong: Water; Dust; Sweat
Level: medium

Q: Heat always flows from a hotter object to a colder one
A: True
Level: easy

Topic 3: Sea and Land Breezes

Q: Cool wind that blows from the sea towards the land during the day
A: Sea breeze
Fill: During the day a ___ blows from the sea towards the land.
Wrong: Land breeze; Monsoon wind; Trade wind
Level: medium

Q: Wind that blows from the land towards the sea at night
A: Land breeze
Fill: At night a ___ blows from the land towards the sea.
Wrong: Sea breeze; Monsoon wind; Cyclone
Level: medium

Q: Moving air caused by the uneven heating of the Earth's surface
A: Wind
Fill: Uneven heating of the Earth's surface causes ___.
Wrong: Rain; Fog; Dew
Level: easy

Q: What warm air does, because it is lighter than the cool air around it
A: Rises
Also: Goes up
Fill: Air becomes lighter when it is heated, so it ___.
Wrong: Sinks; Freezes; Stops
Level: easy

Q: Places near the sea have milder weather than places far from it
A: True
Level: medium`;

const APPROVED_LANDFORMS = `Board: ICSE
Class: 6
Subject: Geography
Chapter 2: Landforms of the Earth

Topic 1: Mountains

Q: Landform that rises steeply far above the land around it, with a narrow peak
A: Mountain
Fill: A ___ rises steeply far above the land around it.
Wrong: Plateau; Plain; Valley
Level: easy

Q: Long chain of mountains joined together
A: Mountain range
Also: Range
Fill: The Himalayas are a ___, a long chain of mountains joined together.
Wrong: Plateau; Delta; Valley
Level: easy

Q: Highest mountain range in the world
A: Himalayas
Fill: The ___ are the highest mountain range in the world.
Wrong: Alps; Andes; Rockies
Level: easy

Q: Highest mountain peak in the world
A: Mount Everest
Also: Everest
Fill: ___ is the highest mountain peak in the world.
Wrong: Kanchenjunga; K2; Nanda Devi
Level: easy

Q: Mountains formed when layers of rock are pushed together and folded
A: Fold mountains
Fill: The Himalayas and the Alps are ___, formed when layers of rock were pushed together.
Wrong: Block mountains; Volcanic mountains; Residual mountains
Level: medium

Q: Mountain built up from lava and ash that pour out of an opening in the Earth's crust
A: Volcano
Also: Volcanic mountain
Fill: Mount Fuji in Japan is a ___, built up from lava and ash.
Wrong: Fold mountain; Block mountain; Plateau
Level: medium

Q: The Aravalli range is one of the oldest mountain ranges in the world
A: True
Level: hard

Topic 2: Plateaus and Plains

Q: Raised area of land with a flat top that stands well above the land around it
A: Plateau
Also: Tableland
Fill: A ___ is a raised area of land with a flat top.
Wrong: Plain; Valley; Delta
Level: easy

Q: Large plateau in southern India, between the Western and Eastern Ghats
A: Deccan Plateau
Also: Deccan
Fill: The ___ lies between the Western Ghats and the Eastern Ghats.
Wrong: Chota Nagpur Plateau; Malwa Plateau; Tibetan Plateau
Level: medium

Q: Large stretch of flat, low land
A: Plain
Fill: A ___ is a large stretch of flat, low land.
Wrong: Plateau; Mountain; Hill
Level: easy

Q: Fine soil carried and laid down by rivers that makes plains fertile
A: Silt
Also: Alluvium
Fill: Rivers lay down fine ___ on their plains, making the land fertile.
Wrong: Sand; Lava; Gravel
Level: medium

Q: Landform made where a river splits into many streams before it meets the sea
A: Delta
Fill: The Ganga and the Brahmaputra form the world's largest ___ before they meet the sea.
Wrong: Estuary; Plateau; Gorge
Level: medium

Q: Land along a river that is covered with water when the river floods
A: Floodplain
Fill: Land along a river that is covered with water when the river floods is called its ___.
Wrong: Delta; Plateau; Valley
Level: hard

Q: Most of the world's people live on plains
A: True
Level: medium`;

const APPROVED_TRADE = `Board: CBSE
Class: 8
Subject: History
Chapter 2: From Trade to Territory

Topic 1: The East India Company Comes East

Q: Year in which the East India Company received a charter from Queen Elizabeth I
A: 1600
Fill: The East India Company received a royal charter in ___.
Wrong: 1498; 1757; 1857
Level: medium

Q: Portuguese sailor who reached India by sea in 1498
A: Vasco da Gama
Fill: In 1498, ___ found the sea route from Europe to India.
Wrong: Christopher Columbus; Ferdinand Magellan; Bartolomeu Dias
Level: easy

Q: River on whose banks the first English factory in Bengal was set up in 1651
A: Hooghly
Also: Hugli
Fill: The first English factory in Bengal was set up on the banks of the river ___ in 1651.
Wrong: Yamuna; Godavari; Narmada
Level: medium

Q: Order of the Mughal emperor in 1717 that let the Company trade in Bengal without paying duty
A: Farman
Also: Firman
Fill: In 1717 the Mughal emperor issued a ___ letting the Company trade without paying duty.
Wrong: Diwani; Subsidy; Treaty
Level: hard

Q: Cotton, silk and spices were among the goods the Company bought in India
A: True
Level: easy

Topic 2: From Trade to Wars

Q: Battle of 1757 in which Robert Clive defeated Sirajuddaula
A: Battle of Plassey
Also: Plassey
Fill: In 1757 Robert Clive defeated Sirajuddaula at the ___.
Wrong: Battle of Buxar; Battle of Panipat; Battle of Haldighati
Level: easy

Q: Nawab of Bengal defeated by the Company in 1757
A: Sirajuddaula
Also: Siraj-ud-daulah
Fill: In 1757 the Company defeated ___, the Nawab of Bengal.
Wrong: Mir Jafar; Murshid Quli Khan; Alivardi Khan
Level: medium

Q: Commander who helped the British win at Plassey and was then made Nawab
A: Mir Jafar
Fill: After Plassey the Company made ___ the Nawab of Bengal.
Wrong: Mir Qasim; Sirajuddaula; Tipu Sultan
Level: medium

Q: English officer who led the Company's army at Plassey
A: Robert Clive
Also: Clive
Fill: The Company's army at Plassey was led by ___.
Wrong: Warren Hastings; Lord Dalhousie; Lord Cornwallis
Level: easy

Q: Battle of 1764 after which the Company was given the Diwani of Bengal
A: Battle of Buxar
Also: Buxar
Fill: The Company's victory at the ___ in 1764 led to the Diwani of Bengal.
Wrong: Battle of Plassey; Battle of Wandiwash; Battle of Seringapatam
Level: medium

Q: Right to collect land revenue that the Mughal emperor granted the Company in 1765
A: Diwani
Fill: In 1765 the Mughal emperor made the Company the Diwan of Bengal, with the ___ of the province.
Wrong: Farman; Subsidy; Nizamat
Level: hard

Topic 3: Company Rule Expands

Q: Policy under which a kingdom passed to the Company if its ruler died without a male heir
A: Doctrine of Lapse
Fill: Under the ___, a kingdom passed to the Company if its ruler died without a male heir.
Wrong: Subsidiary Alliance; Permanent Settlement; Mahalwari system
Level: medium

Q: Governor-General who brought in the Doctrine of Lapse
A: Lord Dalhousie
Also: Dalhousie
Fill: The Doctrine of Lapse was brought in by ___.
Wrong: Lord Wellesley; Lord Cornwallis; Warren Hastings
Level: medium

Q: System under which an Indian ruler had to keep the Company's troops and pay for them
A: Subsidiary Alliance
Fill: Under the ___, Indian rulers had to pay for the British troops kept in their states.
Wrong: Doctrine of Lapse; Permanent Settlement; Ryotwari system
Level: medium

Q: Ruler of Mysore known as the Tiger of Mysore
A: Tipu Sultan
Also: Tipu
Fill: ___ was known as the Tiger of Mysore.
Wrong: Haidar Ali; Ranjit Singh; Shivaji
Level: easy

Q: Kingdom taken over by the Company in 1856, on the ground that it was badly governed
A: Awadh
Also: Oudh
Fill: In 1856 the Company took over ___, saying that it was being misgoverned.
Wrong: Jhansi; Satara; Nagpur
Level: hard

Q: Rani Lakshmibai lost the kingdom of Jhansi under the Doctrine of Lapse
A: True
Level: medium`;

const APPROVED_GEOMETRY = `Board: CBSE
Class: 6
Subject: Mathematics
Chapter 4: Basic Geometrical Ideas

Topic 1: Points, Lines and Rays

Q: Part of a line with two end points
A: Line segment
Also: Segment
Fill: A ___ is a part of a line that has two end points.
Wrong: Ray; Line; Point
Level: easy

Q: Part of a line that starts at a point and goes on endlessly in one direction
A: Ray
Fill: A ___ has one end point and goes on endlessly in one direction.
Wrong: Line segment; Line; Arc
Level: easy

Q: Number of lines that can be drawn through two given points
A: 1
Also: One
Fill: Through two given points, exactly ___ line can be drawn.
Wrong: 0; 2; 3
Level: medium

Q: Lines in a plane that never meet, however far they are extended
A: Parallel lines
Fill: Lines in a plane that never meet are called ___.
Wrong: Intersecting lines; Perpendicular lines; Curved lines
Level: easy

Q: Point where two lines cross each other
A: Point of intersection
Also: Intersection
Fill: Two lines that cross meet at their ___.
Wrong: Midpoint; Centre; End point
Level: medium

Q: Two lines that meet at a point are called intersecting lines
A: True
Level: easy

Topic 2: Polygons

Q: Polygon with three sides
A: Triangle
Fill: A ___ is a polygon with three sides.
Wrong: Quadrilateral; Pentagon; Hexagon
Level: easy

Q: Polygon with four sides
A: Quadrilateral
Fill: A polygon with four sides is called a ___.
Wrong: Triangle; Pentagon; Hexagon
Level: easy

Q: Point where two sides of a polygon meet
A: Vertex
Also: Corner
Fill: The point where two sides of a polygon meet is called a ___.
Wrong: Diagonal; Edge; Centre
Level: easy

Q: Line segment joining two vertices of a polygon that are not next to each other
A: Diagonal
Fill: A ___ joins two vertices of a polygon that are not next to each other.
Wrong: Side; Radius; Ray
Level: medium

Q: Number of diagonals of a quadrilateral
A: 2
Also: Two
Fill: A quadrilateral has ___ diagonals.
Wrong: 1; 3; 4
Level: medium

Q: A triangle has no diagonals
A: True
Level: medium

Topic 3: Circles

Q: Line segment from the centre of a circle to a point on the circle
A: Radius
Fill: A ___ joins the centre of a circle to a point on the circle.
Wrong: Diameter; Chord; Arc
Level: easy

Q: Chord that passes through the centre of a circle
A: Diameter
Fill: The longest chord of a circle, which passes through its centre, is called the ___.
Wrong: Radius; Arc; Tangent
Level: easy

Q: Distance around a circle
A: Circumference
Also: Perimeter
Fill: The distance around a circle is called its ___.
Wrong: Diameter; Area; Radius
Level: easy

Q: Part of a circle between two points on it
A: Arc
Fill: The part of a circle between two points on it is called an ___.
Wrong: Chord; Sector; Radius
Level: medium

Q: Diameter, in cm, of a circle whose radius is 5 cm
A: 10
Fill: A circle with a radius of 5 cm has a diameter of ___ cm.
Wrong: 5; 2.5; 25
Level: medium

Q: Every diameter of a circle is twice as long as its radius
A: True
Level: easy`;

/** Waiting for an HoD. */
const WAITING_CELL = `Board: CBSE
Class: 9
Subject: Science
Chapter 5: The Fundamental Unit of Life

Topic 1: The Cell

Q: Basic unit of structure and function of all living things
A: Cell
Fill: The ___ is the basic unit of structure and function of all living things.
Wrong: Tissue; Organ; Atom
Level: easy

Q: Scientist who first saw cells, in a thin slice of cork, in 1665
A: Robert Hooke
Also: Hooke
Fill: In 1665 ___ saw cells in a thin slice of cork.
Wrong: Robert Brown; Anton van Leeuwenhoek; Rudolf Virchow
Level: medium

Q: Jelly-like substance that fills the cell inside its membrane
A: Cytoplasm
Fill: The ___ is the jelly-like substance inside the cell membrane.
Wrong: Nucleus; Cell sap; Chlorophyll
Level: easy

Q: Part of the cell that controls all its activities
A: Nucleus
Fill: The ___ controls all the activities of the cell.
Wrong: Cytoplasm; Cell wall; Vacuole
Level: easy

Q: Movement of water through a selectively permeable membrane from a dilute solution to a concentrated one
A: Osmosis
Fill: A raisin kept in water swells up as water enters it by ___.
Wrong: Diffusion; Evaporation; Transpiration
Level: medium

Topic 2: Cell Organelles

Q: Organelles known as the powerhouses of the cell
A: Mitochondria
Also: Mitochondrion
Fill: The ___ release energy for the cell, which is why they are called its powerhouses.
Wrong: Ribosomes; Golgi apparatus; Lysosomes
Level: easy

Q: Organelles in plant cells where food is made using sunlight
A: Chloroplasts
Also: Chloroplast
Fill: Plants make food in their ___, which contain chlorophyll.
Wrong: Mitochondria; Vacuoles; Ribosomes
Level: medium

Q: Organelles that hold digestive enzymes and are called the suicide bags of the cell
A: Lysosomes
Also: Lysosome
Fill: ___ are called the suicide bags of the cell.
Wrong: Ribosomes; Plastids; Centrosomes
Level: hard

Q: Plant cells have a cell wall but animal cells do not
A: True
Level: easy`;

const WAITING_FLAME = `Board: CBSE
Class: 8
Subject: Science
Chapter 6: Combustion and Flame

Topic 1: Combustion

Q: Chemical process in which a substance reacts with oxygen and gives off heat
A: Combustion
Also: Burning
Fill: Wood reacting with oxygen and giving off heat and light is an example of ___.
Wrong: Condensation; Corrosion; Evaporation
Level: easy

Q: Lowest temperature at which a substance catches fire
A: Ignition temperature
Fill: A substance does not catch fire until it reaches its ___.
Wrong: Boiling point; Melting point; Freezing point
Level: medium

Q: Substance that is burnt to give heat
A: Fuel
Fill: Wood, coal and LPG are each a ___.
Wrong: Oxidant; Ash; Smoke
Level: easy

Q: Gas from the air that is needed for burning
A: Oxygen
Also: O2
Fill: A burning candle goes out when it is covered by a jar because the ___ inside runs out.
Wrong: Nitrogen; Carbon dioxide; Hydrogen
Level: easy

Q: Water is used to put out fires in electrical equipment
A: False
Level: medium

Topic 2: Flame

Q: Hottest zone of a candle flame
A: Outermost zone
Also: Non-luminous zone
Also: Outer zone
Fill: The ___ of a candle flame is the hottest part of it.
Wrong: Innermost zone; Middle zone; Luminous zone
Level: hard

Q: Colour of the outermost zone of a candle flame
A: Blue
Fill: The outermost zone of a candle flame is ___.
Wrong: Yellow; Black; Red
Level: medium

Q: Amount of heat a fuel gives when one kilogram of it burns completely
A: Calorific value
Fill: The heat given when 1 kg of a fuel burns completely is called its ___.
Wrong: Ignition temperature; Boiling point; Density
Level: hard`;

/** Rejected: two questions in the Rejected tab. Both read well; what is wrong is the science, which only a reviewer sees. */
const REJECTED_HEAT = `Board: CBSE
Class: 7
Subject: Science
Chapter 4: Heat

Topic 2: Transfer of Heat

Q: Process by which heat flows from a colder object to a hotter one
A: Conduction
Fill: Heat flows from a colder object to a hotter one by ___.
Wrong: Convection; Radiation; Evaporation
Level: medium

Topic 3: Sea and Land Breezes

Q: Wind that blows from the land towards the sea during the day
A: Land breeze
Fill: During the day a ___ blows from the land towards the sea.
Wrong: Sea breeze; Monsoon wind; Trade wind
Level: medium`;

/** Every made-up text, for the test that each one passes the checker. */
/**
 * Waiting, from Meera: a batch like a chatbot's, mostly fine, with one of each thing the page asks the HoD to check
 * ("Please check"): an answer that doesn't fit the gap (twice), × in the answer but x in an option, "always" in a
 * True/False, a wrong option holding the answer, two questions in a topic with the same answer, and an answer much
 * longer than its options. So "Approve all" asks first, and the flagged box has something to show.
 */
const WAITING_PHYSICS = `Board: ISC
Class: 12
Subject: Physics
Chapter 3: Current Electricity

Topic 1: Electric Current

Q: SI unit of electric current
A: Ampere
Also: A
Fill: The SI unit of electric current is the ___.
Wrong: Volt; Ohm; Coulomb
Level: easy

Q: Charge on one electron, in coulombs
A: -1.6 × 10^-19
Also: -1.6e-19
Fill: One electron carries a charge of ___ coulomb.
Wrong: +1.6 × 10^-19; -1.6 × 10^-18; -1.6 x 10^-20
Level: medium

Q: Electrons in a metal wire always drift towards the positive end of a cell
A: True
Level: medium

Q: Device used to measure the current in a circuit
A: Ammeter
Fill: The current in a circuit is measured with an ___.
Wrong: Voltmeter; Barometer; Thermometer
Level: easy

Topic 2: Ohm's Law and Resistance

Q: SI unit of electrical resistance
A: Ohm
Also: Ω
Fill: Electrical resistance is measured in a unit called the ___.
Wrong: Ohm metre; Siemens; Volt
Level: easy

Q: Unit of resistance equal to one volt per ampere
A: Ohm
Fill: One volt per ampere makes one ___ of resistance.
Wrong: Watt; Joule; Farad
Level: medium

Q: Relation between potential difference, current and resistance
A: V = IR
Fill: Ohm's law for a conductor is written as ___.
Wrong: V = I/R; V = R/I; V = I + R
Level: easy

Q: What happens to the resistance of a wire when its length is doubled
A: Becomes double
Fill: When a wire's length is doubled, its resistance becomes ___ its earlier value.
Wrong: Half; Four times; One-fourth
Level: medium

Q: How the resistance of a metal wire changes as it gets hotter
A: It goes up with temperature
Fill: As a metal wire gets hotter, its resistance ___.
Wrong: Falls; Stays same; Becomes zero
Level: medium

Topic 3: Combination of Resistors

Q: Equivalent resistance of resistors joined in series
A: Sum of resistances
Fill: In series, the equivalent resistance is the ___ of the individual resistances.
Wrong: Product; Difference; Reciprocal sum
Level: easy

Q: Equivalent resistance of two 6 ohm resistors joined in parallel, in ohms
A: 3
Fill: Two 6 ohm resistors in parallel have an equivalent resistance of ___ ohms.
Wrong: 12; 6; 36
Level: medium

Q: Way of joining resistors so that the same current flows through each of them
A: Series
Fill: When the same current flows through every resistor, they are joined in ___.
Wrong: Parallel; Mixed; Star
Level: easy`;

/** Rejected together, with one reason. Their answers don't fit the
 * gaps, which is the reason given. */
const REJECTED_REACTIONS = `Board: CBSE
Class: 10
Subject: Science
Chapter 1: Chemical Reactions and Equations

Topic 2: Types of Chemical Reactions

Q: Reaction in which two or more substances join to form a single product
A: Combination reaction
Fill: When two substances join to form one product, a ___ reaction has taken place.
Wrong: Decomposition reaction; Displacement reaction; Double displacement reaction
Level: easy

Q: What calcium carbonate does when it is heated strongly
A: Breaks down
Fill: When heated strongly, calcium carbonate breaks ___ into lime and carbon dioxide.
Wrong: Melts; Boils; Freezes
Level: medium

Topic 3: Effects of Oxidation in Everyday Life

Q: Slow damage of iron left in moist air
A: Rusting of iron
Fill: The slow damage of iron left in moist air is called ___ of iron.
Wrong: Melting; Burning; Plating
Level: easy`;
const NOTE_GAPS = "The answers don't fit the gaps in the Fill sentences. Read each one with the answer in the gap, and write only the missing words.";

export const DUMMY_TEXTS = { APPROVED_HEAT, APPROVED_LANDFORMS, APPROVED_TRADE, APPROVED_GEOMETRY, WAITING_CELL, WAITING_FLAME, WAITING_PHYSICS, REJECTED_HEAT, REJECTED_REACTIONS };

const NOTE_WRONG_WAY = 'Heat flows from a hotter object to a colder one, never the other way. Please rewrite the question.';
const NOTE_LAND_BREEZE = 'A land breeze blows at night. During the day the breeze comes from the sea.';

/** A chapter on the made-up list, with its topics numbered from 1. */
function listed(board: string, cls: number, subject: string, no: number, name: string, topics: string[]): ListChapter {
  const id = chapterId(checkBoard(board).code, cls, checkSubject(subject).code, no)!;
  return { chapter_id: id, board, class: cls, subject, chapter_no: no, name, topics: topics.map((t, i) => ({ topic_id: topicId(id, i + 1)!, topic_no: i + 1, name: t })), open: !topics.length };
}
/** The made-up chapters with topics: the ones the made-up questions use, the formatter's example, one with no
 * questions yet, and one the list gives no topics (its questions may go under topics of their own). */
const MADE_UP: ListChapter[] = [
  listed('ICSE', 6, 'Geography', 2, 'Landforms of the Earth', ['Mountains', 'Plateaus and Plains']),
  listed('CBSE', 6, 'Mathematics', 4, 'Basic Geometrical Ideas', ['Points, Lines and Rays', 'Polygons', 'Circles']),
  listed('CBSE', 8, 'History', 2, 'From Trade to Territory', ['The East India Company Comes East', 'From Trade to Wars', 'Company Rule Expands']),
  listed('CBSE', 7, 'Science', 4, 'Heat', ['Hot and Cold', 'Transfer of Heat', 'Sea and Land Breezes']),
  listed('CBSE', 7, 'Science', 5, 'Acids, Bases and Salts', ['Acids and Bases', 'Indicators', 'Neutralisation']),
  listed('CBSE', 8, 'Science', 6, 'Combustion and Flame', ['Combustion', 'Flame']),
  listed('CBSE', 7, 'Science', 2, 'Nutrition in Animals', []),
  listed('CBSE', 9, 'Science', 5, 'The Fundamental Unit of Life', ['The Cell', 'Cell Organelles']),
  listed('CBSE', 10, 'Science', 1, 'Chemical Reactions and Equations', ['Chemical Equations', 'Types of Chemical Reactions', 'Effects of Oxidation in Everyday Life']),
  listed('ISC', 12, 'Physics', 3, 'Current Electricity', ['Electric Current', "Ohm's Law and Resistance", 'Combination of Resistors']),
];

/** The sample list of chapters (games-sample-chapters.json: the games list as it is, with CBSE's electives), with no topics. */
interface SampleGroup { board: string; class: number; subject: string; chapters: [number, string][] }
const SAMPLE: ListChapter[] = (JSON.parse(SAMPLE_JSON) as { groups: SampleGroup[] }).groups
  .flatMap((g) => g.chapters.map(([no, name]) => listed(g.board, g.class, g.subject, no, name, [])));

/** Where a made-up chapter the sample has no chapter of the same name for goes in dummy mode: onto a real chapter of the
 * list (its board, class, subject and number), so the list is exactly the sample and the demo's questions sit under it. */
const HOMES: Record<string, { board: string; class: number; subject: string; no: number }> = {
  CBSE07SCI04: { board: 'CBSE', class: 7, subject: 'Science', no: 7 }, // Heat -> Heat Transfer in Nature
  CBSE07SCI05: { board: 'CBSE', class: 7, subject: 'Science', no: 2 }, // Acids, Bases and Salts -> Exploring Substances
  CBSE07SCI02: { board: 'CBSE', class: 7, subject: 'Science', no: 9 }, // Nutrition in Animals -> Life Processes in Animals
  CBSE08SCI06: { board: 'CBSE', class: 7, subject: 'Science', no: 5 }, // Combustion and Flame -> Changes Around Us
  CBSE09SCI05: { board: 'CBSE', class: 9, subject: 'Science', no: 2 }, // The Fundamental Unit of Life -> Cell
  CBSE06MAT04: { board: 'CBSE', class: 6, subject: 'Mathematics', no: 2 }, // Basic Geometrical Ideas -> Lines and Angles
  CBSE08HIS02: { board: 'CBSE', class: 8, subject: 'Social Science', no: 4 }, // From Trade to Territory -> The Colonial Era in India
  ICSE06GEO02: { board: 'CBSE', class: 6, subject: 'Social Science', no: 3 }, // Landforms of the Earth -> Landforms and Life
};

/**
 * The list dummy mode starts with: exactly the sample list. A made-up chapter the sample has under the same name gives
 * it its topics; any other made-up chapter goes onto the real chapter `HOMES` names, giving it its topics, and the
 * made-up questions' header lines (Board to Chapter) are rewritten to match (`MOVED`). The real list comes from the
 * database.
 */
const { list: SAMPLE_LIST, moved: MOVED } = (() => {
  const list = [...SAMPLE];
  const moved: [string, string][] = [];
  const inGroup = (a: ListChapter, b: ListChapter) => a.board === b.board && a.class === b.class && a.subject === b.subject;
  const head = (c: { board: string; class: number; subject: string; chapter_no: number; name: string }) =>
    `Board: ${c.board}\nClass: ${c.class}\nSubject: ${c.subject}\nChapter ${c.chapter_no}: ${c.name}`;
  for (const m of MADE_UP) {
    const topics = m.topics.map((t) => t.name);
    const same = list.findIndex((c) => inGroup(c, m) && sameName(c.name, m.name));
    if (same >= 0) { list[same] = listed(m.board, m.class, m.subject, list[same].chapter_no, list[same].name, topics); continue; }
    const home = HOMES[m.chapter_id];
    const at = home ? list.findIndex((c) => c.board === home.board && c.class === home.class && c.subject === home.subject && c.chapter_no === home.no) : -1;
    if (at < 0) throw new Error(`The made-up chapter ${m.chapter_id} has no chapter to sit on in the sample list.`);
    const to = list[at];
    list[at] = listed(to.board, to.class, to.subject, to.chapter_no, to.name, topics);
    moved.push([head(m), head(to)]);
  }
  return { list, moved };
})();
export const DUMMY_LIST: ListChapter[] = SAMPLE_LIST;
/** The made-up chapters only, as the tests start with them. */
export const DUMMY_MADE_UP: ListChapter[] = MADE_UP;
/** A made-up text with its Chapter lines where the sample list has those chapters. */
const onSample = (text: string) => MOVED.reduce((t, [from, to]) => t.split(from).join(to), text);

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
/** How the database compares two questions: case, extra spaces and punctuation at the end don't matter. */
const norm = (t: string) => t.trim().replace(/[\s?.!:;,।]+$/u, '').replace(/\s+/g, ' ').toLowerCase();
const many = (n: number) => (n === 1 ? '1 question' : `${n} questions`);
/** A group's chapters as the database gives them for saving (games.list_group), and a form of them to compare. */
const asSaved = (cs: ListChapter[]): SavedChapter[] => cs.map((c) => ({
  chapter_id: c.chapter_id, chapter_no: c.chapter_no, name: c.name, open: c.open ?? !c.topics.length, topics: c.topics.map((t) => ({ topic_no: t.topic_no, name: t.name })),
}));
const canon = (cs: SavedChapter[]) => JSON.stringify([...cs].sort((a, b) => a.chapter_no - b.chapter_no)
  .map((c) => [c.chapter_id, c.chapter_no, c.name, c.open, [...c.topics].sort((a, b) => a.topic_no - b.topic_no).map((t) => [t.topic_no, t.name])]));
const indiaDay = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)).replace(/-/g, '');

function seed(sample: boolean): State {
  const list = sample ? DUMMY_LIST : MADE_UP;
  const textOf = (t: string) => (sample ? onSample(t) : t);
  const s: State = {
    team: [
      { ...MODERATOR, role: 'admin', moderator: true, added_at: hoursAgo(24 * 30), last_seen_at: hoursAgo(5), name: MODERATOR.name },
      { ...HOD, role: 'hod', moderator: false, added_at: hoursAgo(24 * 20), last_seen_at: hoursAgo(2), name: HOD.name },
      { ...ROHAN, role: 'member', moderator: false, added_at: hoursAgo(24 * 10), last_seen_at: hoursAgo(26), name: ROHAN.name },
      { ...PRIYA, role: 'member', moderator: false, added_at: hoursAgo(24 * 3), last_seen_at: null, name: PRIYA.name },
      { ...MEERA, role: 'member', moderator: false, added_at: hoursAgo(24 * 2), last_seen_at: hoursAgo(0.5), name: MEERA.name },
      ...(sample ? [...MORE.map((p, i) => ({ ...p, role: 'member' as const, moderator: false, added_at: hoursAgo(24 * (4 + i)), last_seen_at: hoursAgo(1 + i * 3), name: p.name })),
        { ...KABIR, role: 'member' as const, moderator: false, added_at: hoursAgo(20), last_seen_at: hoursAgo(19), name: KABIR.name }] : []),
      { ...DUMMY_ME, role: 'admin', moderator: false, added_at: hoursAgo(24 * 15), last_seen_at: hoursAgo(0.1) },
    ],
    batches: [],
    questions: [],
    catalog: structuredClone(list),
    log: [{ at: hoursAgo(24 * 30), by: MODERATOR.name, action: 'add', detail: `Added ${list.length} chapters and ${list.reduce((n, c) => n + c.topics.length, 0)} topics.` }],
    // the dummy page starts with a target set two days ago (the tests start with none)
    target: sample ? { unit: 'batches', amount: 6, period: 'week', startsAt: hoursAgo(48), endsAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), setBy: HOD.email } : null,
    past: sample ? pastDecisions() : [],
    dayLimit: null,
    own: {},
  };
  const put = (text: string, who: { email: string; name: string }, sentAt: string, status: Status, reviewedAt: string | null, note = '', by = HOD.email) => {
    const ids = add(s, format(textOf(text)).rows, who, sentAt).ids;
    for (const q of s.questions) {
      if (!ids.includes(q.id)) continue;
      q.demo = true;
      q.status = status;
      q.reviewedAt = reviewedAt;
      q.reviewedBy = status === 'pending' ? null : by;
      q.note = status === 'rejected' ? note : '';
    }
  };
  put(APPROVED_HEAT, ROHAN, hoursAgo(24 * 9), 'approved', hoursAgo(24 * 8), '', DUMMY_ME.email);
  put(APPROVED_LANDFORMS, PRIYA, hoursAgo(24 * 7), 'approved', hoursAgo(24 * 6));
  put(APPROVED_TRADE, ROHAN, hoursAgo(24 * 5), 'approved', hoursAgo(24 * 4), '', DUMMY_ME.email);
  put(APPROVED_GEOMETRY, PRIYA, hoursAgo(24 * 4), 'approved', hoursAgo(24 * 3));
  put(REJECTED_HEAT, DUMMY_ME, hoursAgo(30), 'rejected', hoursAgo(20));
  const [wrongWay, landBreeze] = s.questions.filter((q) => q.status === 'rejected');
  wrongWay.note = NOTE_WRONG_WAY;
  landBreeze.note = NOTE_LAND_BREEZE;
  put(WAITING_CELL, ROHAN, hoursAgo(3), 'pending', null);
  put(WAITING_FLAME, PRIYA, hoursAgo(1), 'pending', null);
  put(WAITING_PHYSICS, MEERA, hoursAgo(0.5), 'pending', null);
  put(REJECTED_REACTIONS, DUMMY_ME, hoursAgo(8), 'rejected', hoursAgo(6), NOTE_GAPS, DUMMY_ME.email);
  return s;
}

/**
 * Dummy mode only: when the person's board has nothing real left, Get questions makes "Dummy questions" batches, so it never
 * runs out for Class 9 and below, and runs out after DUMMY_HIGH_MAX of them on each board for Class 10 and up (to see the "run out" popup and its "Go to").
 * Each question trips one "Please check" note and says which in its own words. The live site never does this.
 */
const DUMMY_BLOCKS = `Q: Dummy: two answers
A: Red or blue
Wrong: Pink or green; Black or grey; Tan or teal

Q: Dummy: full stop
A: Cat.
Wrong: Dog; Cow; Pig

Q: Dummy: long answer
A: A very long answer here
Wrong: One; Two; Six

Q: Dummy: × and x
A: 2 × 3
Wrong: 2 x 4; 3 x 3; 4 x 2

Q: Dummy: option holds answer
A: Salt
Wrong: Rock salt; Sugar; Sand

Q: Dummy: this is always true
A: True

Q: Dummy: unit differs
A: 6 V
Wrong: 6 A; 2 A; 1 A

Q: Dummy: capital differs
A: Apple
Wrong: mango; grape; lemon

Q: Dummy: option letter
A: Option B
Wrong: Option A; Option C; Option D

Q: Which dummy is not red
A: Blue
Wrong: Red; Crimson; Scarlet

Q: Dummy: city in the map
A: Pune
Wrong: Goa; Agra; Ooty

Q: Dummy: word twice
A: Becomes big
Fill: It becomes ___ now.
Wrong: Small; Tiny; Short

Q: Dummy: same answer one
A: Seven
Wrong: Six; Five; Four

Q: Dummy: same answer two
A: Seven
Wrong: Two; Nine; Ten

Q: Dummy: made from memory
A: Rain
Wrong: Snow; Hail; Fog
Source: memory`;
const DUMMY_HIGH_MAX = 4;

/** Adds rows as one batch, by the database's rules. */
function add(s: State, rows: Row[], who: { email: string; name: string }, at = new Date().toISOString()) {
  const day = indiaDay(at);
  const seq = s.batches.filter((b) => b.id.startsWith(`B${day}-`)).length + 1;
  const batch: Batch = { id: `B${day}-${pad2(seq)}`, at };
  const out = { ids: [] as string[], already: 0 };
  const seen = new Set<string>();
  for (const r0 of rows) {
    const { problem, row: r } = onTheList(s.catalog, r0, usedBy(s));
    if (problem) throw new Error(problem);
    const cid = r.chapter_id!;
    const key = `${cid}|${norm(r.question)}`;
    if (seen.has(key) || s.questions.some((x) => x.chapter_id === cid && norm(x.question) === norm(r.question) && x.status !== 'rejected')) {
      out.already++;
      continue;
    }
    seen.add(key);
    const tno = r.topic_no ?? 0;
    const n = Math.max(0, ...s.questions.filter((x) => x.chapter_id === cid && (x.topic_no ?? 0) === tno).map((x) => x.question_no)) + 1;
    if (n > 999) {
      throw new Error(`${r.topic_no === null ? `Chapter ${r.chapter_no} ("${r.chapter}")` : `Topic ${r.topic_no} ("${r.topic}") of chapter ${r.chapter_no}`} already has 999 questions, the most it can hold. Nothing was sent.`);
    }
    const id = `${cid}T${pad2(tno)}Q${String(n).padStart(3, '0')}`;
    s.questions.push({
      ...r, line: 0, end: undefined, under: undefined, question: r.question.trim(), answer: r.answer.trim(), also: r.also.map((o) => o.trim()), fill: r.fill?.trim() || null,
      wrong_options: (r.wrong_options ?? []).map((o) => o.trim()), topic_id: r.topic_no === null ? null : `${cid}T${pad2(tno)}`, question_no: n,
      id, batch: batch.id, status: 'pending', note: '', reviewedAt: null, teacherEmail: who.email, reviewedBy: null,
    });
    out.ids.push(id);
  }
  if (out.ids.length) s.batches.push(batch);
  return { batchId: out.ids.length ? batch.id : null, ...out };
}

/**
 * The chapter must be on the list (under its name, the one kept), as in the database. Its topics are the list's when
 * the list gives it any; otherwise its questions may go under topics of their own, and a new one is added to the
 * chapter here (so check a batch against a copy of the list first).
 */
/** Whether a topic of a chapter has any question (of any status). */
/** Whether a topic of a chapter has a question of someone's own (the made-up starting questions don't count: the real site has no topics on these chapters, so they must not keep the demo's). */
const usedBy = (s: State) => (chapterId: string, topicNo: number) => s.questions.some((q) => !q.demo && q.chapter_id === chapterId && (q.topic_no ?? 0) === topicNo);

function onTheList(catalog: ListChapter[], r: Row, used: (chapterId: string, topicNo: number) => boolean): { problem?: string; row: Row } {
  const ch = catalog.find((c) => c.chapter_id === r.chapter_id);
  if (!ch) return { problem: `Chapter ${r.chapter_no} (${r.board}, class ${r.class}, ${r.subject}) isn't on the list of chapters.`, row: r };
  if (norm(ch.name) !== norm(r.chapter)) return { problem: `Chapter ${ch.chapter_no} is called "${ch.name}" on the list, not "${r.chapter}".`, row: r };
  // topics nobody has used are quietly replaced by the topics sent (the ones with questions stay; the chapter then takes topics of its own)
  if (!(ch.open ?? !ch.topics.length)) {
    const matches = r.topic_no !== null && ch.topics.some((t) => t.topic_no === r.topic_no && norm(t.name) === norm(r.topic.trim()));
    if (!matches && ch.topics.some((t) => !used(ch.chapter_id, t.topic_no))) {
      ch.topics = ch.topics.filter((t) => used(ch.chapter_id, t.topic_no));
      ch.open = true;
    }
  }
  const open = ch.open ?? !ch.topics.length;
  if (r.topic_no === null) {
    if (!open) return { problem: `A question in chapter ${ch.chapter_no} ("${ch.name}") has no topic. Put it under one of the chapter's topics.`, row: r };
    return { row: { ...r, chapter: ch.name, topic: '' } };
  }
  const name = r.topic.trim();
  let tp = ch.topics.find((t) => t.topic_no === r.topic_no);
  if (tp && norm(tp.name) !== norm(name)) return { problem: `Topic ${r.topic_no} of chapter ${ch.chapter_no} is called "${tp.name}"${open ? '' : ' on the list'}, not "${name}".`, row: r };
  if (!tp) {
    if (!open) return { problem: `Chapter ${ch.chapter_no} ("${ch.name}") has no topic ${r.topic_no} on the list.`, row: r };
    if (r.topic_no < 1 || r.topic_no > 99 || !name || name.length > 120) return { problem: `A topic needs a number from 1 to 99 and a name of at most 120 characters: "${r.question}".`, row: r };
    const same = ch.topics.find((t) => norm(t.name) === norm(name));
    if (same) return { problem: `Chapter ${ch.chapter_no} ("${ch.name}") already has "${same.name}" as topic ${same.topic_no}.`, row: r };
    tp = { topic_id: topicId(ch.chapter_id, r.topic_no)!, topic_no: r.topic_no, name };
    ch.topics = [...ch.topics, tp].sort((a, b) => a.topic_no - b.topic_no);
    ch.open = true;
  }
  return { row: { ...r, chapter: ch.name, topic: tp.name } };
}

/** The board and subject must be on the site's lists and match the chapter ID's codes; other answers, the fill-in
 * sentence and wrong options as the database checks them. */
function codesProblem(r: Row): string | null {
  const board = checkBoard(r.board).code;
  const subject = checkSubject(r.subject).code;
  if (!board) return `The board "${r.board}" isn't on the site's list.`;
  if (!subject) return `The subject "${r.subject}" isn't on the site's list.`;
  if (!r.chapter_id?.startsWith(`${board}${pad2(r.class ?? 0)}${subject}`)) return 'A chapter ID doesn\'t match its board, class and subject.';
  const wrong = (r.wrong_options ?? []).map((o) => o.trim());
  if (wrong.length > 5) return `A question has more than 5 wrong options: "${r.question}".`;
  if (wrong.some((o) => !o || o.length > 100)) return `A wrong option is empty or longer than 100 characters: "${r.question}".`;
  if (wrong.some((o) => norm(o) === norm(r.answer))) return `A wrong option is the same as the answer: "${r.question}".`;
  if (new Set(wrong.map(norm)).size < wrong.length) return `A question has the same wrong option twice: "${r.question}".`;
  const also = r.also.map((o) => o.trim());
  if (also.length > 5) return `A question has more than 5 other answers: "${r.question}".`;
  if (also.some((o) => !o || o.length > 100)) return `Another answer is empty or longer than 100 characters: "${r.question}".`;
  if (also.some((o) => norm(o) === norm(r.answer)) || new Set(also.map(norm)).size < also.length) return `Another answer repeats the answer or another one: "${r.question}".`;
  const fill = r.fill?.trim() ?? '';
  if (fill && ((fill.match(/_{3,}/g) ?? []).length !== 1 || fill.length > 300)) return `The fill-in sentence needs exactly one ___ and at most 300 characters: "${r.question}".`;
  return null;
}

const strip = ({ teacherEmail: _t, reviewedBy: _r, demo: _d, ...q }: FakeQuestion): BankQuestion => q;
const byChapterOrder = (a: BankQuestion, b: BankQuestion) =>
  (a.class ?? 0) - (b.class ?? 0) || a.subject.localeCompare(b.subject) || (a.chapter_no ?? 0) - (b.chapter_no ?? 0)
  || (a.topic_no ?? 0) - (b.topic_no ?? 0) || a.question_no - b.question_no || a.id.localeCompare(b.id);

export type FakeGamesApi = GamesApi & {
  /** Puts the made-up questions and team back as they started. */
  reset(): void;
  /** Every approved question back to waiting: the games have nothing approved to play (Try the games' demo). */
  noneApproved(): void;
  /** Makes every hold look as if it had not been renewed for `ms`: the lease lapses (Get questions' timeout). */
  ageClaims(ms: number): void;
  /** Test hook: every hold looks as if it had been taken `ms` ago and renewed since (the database stops renewing after 3 hours). */
  ageHoldsTaken(ms: number): void;
  /** Test hook: pretend the database lacks the SQL for Skip batch / Skip question (`skip`) or Edit (`edit`): the buttons then hide. */
  setHas(has: { skip?: boolean; edit?: boolean }): void;
  /** Test hook: every question in every state, as the database holds them (the pages only ever see a person's own). */
  all(): Bank;
  /** Which role the dummy "you" has; null takes you off the team; 'reauth' is signed in with a password. */
  setRole(role: RoleCheck): void;
  role(): RoleCheck;
};

/** `slow`: each call takes a moment, like the real database, so loading states show (tests pass false). */
/** `sample`: start with the sample list of chapters around the made-up ones (dummy mode), or the made-up ones only (tests). */
/** `endless`: the dummy page's own Get questions, which makes "Dummy questions" batches when a board has nothing real left (DUMMY_BLOCKS). */
export function createFakeGamesApi(slow = true, sample = true, endless = false): FakeGamesApi {
  const wait = (ms = 250) => (slow ? new Promise((done) => setTimeout(done, ms)) : Promise.resolve());
  let s = seed(sample);
  /** Get questions: who holds which batch (by email, with when it was last seen), as the database's claims table does: a 2 minute lease. */
  let claims = new Map<string, { reviewer: string; at: number; since: number }>();
  let has = { skip: true, edit: true };
  const HOLD_MS = 2 * 60_000;
  /** As the database: a hold is renewed for 3 hours in all (games.claims_keepalive). */
  const HOLD_MAX_MS = 3 * 60 * 60_000;
  /** Dummy questions batches made so far (dummy mode only). */
  let dummyIds = 0;
  const dummyMade = new Map<string, number>(); // made-up batches given out, per board (lower case)
  const madeOn = (board: string) => dummyMade.get(board) ?? 0;
  /** Signed in with a password: on the team or not, nothing counts until they sign in with Google or a link. */
  let password = false;
  const me = () => s.team.find((p) => p.email === DUMMY_ME.email) ?? null;
  const roleOf = (): RoleCheck => (password ? 'reauth' : me()?.role ?? null);
  const need = (what: 'team' | 'hod' | 'admin') => {
    const r = roleOf();
    if (!r || r === 'reauth') throw new Error('Only people on the games team can do this. Sign in with Google, using the email on the team\'s list.');
    if (what === 'admin' && r !== 'admin') throw new Error('Only an admin can do this.');
  };
  const nameOf = (email: string | null) => s.team.find((p) => p.email === email)?.name ?? 'Your HoD';
  /** The target as games.target() gives it. */
  const targetNow = (): Target | null => {
    if (!s.target) return null;
    // the week or month it is in now (games.target_round)
    const t = { ...s.target, ...roundOf(s.target.period, s.target.startsAt, s.target.endsAt) };
    const boss = roleOf() === 'admin' || roleOf() === 'hod';
    // only members work towards it (owner, 20 December 2026): an HoD or admin has no count of their own and isn't in the list
    return {
      unit: t.unit, amount: (roleOf() === 'member' && s.own[DUMMY_ME.email]?.amount) || t.amount, period: t.period, startsAt: t.startsAt, endsAt: t.endsAt, setBy: s.team.find((p) => p.email === t.setBy)?.name ?? 'An HoD',
      maxBatches: roleOf() === 'member' ? dayCap(DUMMY_ME.email) : s.dayLimit,
      mine: roleOf() === 'member' ? targetDone(DUMMY_ME.email, t) : null,
      people: boss ? s.team.filter((p) => p.role === 'member' && !p.moderator).sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email))
        .map((p) => ({ email: p.email, name: p.name, role: p.role, done: targetDone(p.email, t), amount: s.own[p.email]?.amount ?? t.amount, ownAmount: s.own[p.email]?.amount ?? null, ownMax: s.own[p.email]?.max ?? null })) : null,
    };
  };
  /** Everything one person decided: the questions they hold decided now, and (dummy mode) what they decided before. */
  const decisionsOf = (email: string): PastDecision[] => [
    ...s.questions.filter((q) => q.reviewedBy === email && (q.status === 'approved' || q.status === 'rejected') && q.reviewedAt)
      .map((q) => ({ by: email, batch: q.batch, status: q.status as 'approved' | 'rejected', at: q.reviewedAt! })),
    ...s.past.filter((d) => d.by === email),
  ];
  /** The target's count for one person, as games.target_done: questions decided between the start and the end; or batches with a
   * question they decided then and nothing of it left waiting, or that they no longer hold. */
  const targetDone = (email: string, t: FakeTarget) => {
    const from = Math.max(new Date(t.startsAt).getTime(), new Date(s.own[email]?.resetAt ?? 0).getTime());
    const to = new Date(t.endsAt).getTime();
    const decided = decisionsOf(email).filter((d) => new Date(d.at).getTime() >= from && new Date(d.at).getTime() < to);
    if (t.unit === 'questions') return decided.length;
    return new Set(decided.map((d) => d.batch).filter((b) => !s.questions.some((w) => w.batch === b && w.status === 'pending') || claims.get(b)?.reviewer !== email)).size;
  };
  /** The most batches a day for one person: their own, else the team's (games.day_cap). */
  const dayCap = (email: string) => s.own[email]?.max ?? s.dayLimit;
  /** The batches they have checked something of today, midnight to midnight in India (games.today_batches). */
  const todayBatches = (email: string) => {
    const from = new Date(endOfDay(indiaDayOf(new Date().toISOString()))!).getTime() + 1 - 86_400_000;
    return new Set(decisionsOf(email).filter((d) => new Date(d.at).getTime() >= from).map((d) => d.batch));
  };
  /** Refuses a change to one person's settings as the database does, then gives back the target. */
  const forMember = async (email: string, change: (mail: string) => void) => {
    await wait();
    need('team');
    if (roleOf() === 'member') throw new Error("Only HoDs and admins can set the team's target.");
    const mail = email.trim().toLowerCase();
    if (!s.team.some((p) => p.email === mail && p.role === 'member' && !p.moderator)) throw new Error("That person isn't a member of the team.");
    change(mail);
    return targetNow();
  };
  const checkMax = (max: number | null) => { if (max !== null && (!Number.isInteger(max) || max < 1 || max > 1000)) throw new Error('The most batches a day is a number from 1 to 1000.'); };
  /** The list's helpers, as in the database (games.list_*). */
  const label = (c: ListChapter) => `Chapter ${c.chapter_no} (${c.board} class ${c.class} ${c.subject})`;
  const note = (action: ListChange['action'], detail: string) => s.log.push({ at: new Date().toISOString(), by: DUMMY_ME.name, action, detail });
  /** One board, class and subject's save, by the database's rules (games.admin_save_chapters). */
  const saveOne = (save: ListSave) => {
    const board = ALL_BOARDS.find((x) => x.name === save.board);
    if (!board) throw new Error(`The board "${save.board}" isn't on the site's list.`);
    const subject = SUBJECTS.find((x) => x.name === save.subject);
    if (!subject) throw new Error(`The subject "${save.subject}" isn't on the site's list.`);
    const cls = save.class;
    if (!Number.isInteger(cls) || cls < 1 || cls > 12) throw new Error('The class must be from 1 to 12.');
    const grp = `${board.name} class ${cls} ${subject.name}`;
    const inGroup = (c: ListChapter) => c.board === board.name && c.class === cls && c.subject === subject.name;
    if (canon(save.before) !== canon(asSaved(s.catalog.filter(inGroup)))) {
      throw new Error(`The chapters of ${grp} changed after you opened them (another admin saved changes, or a question was sent under a new topic). Nothing was saved: press Revert changes to see them as they are now, then make your changes again.`);
    }
    const count = (cid: string, tno?: number) => s.questions.filter((q) => q.chapter_id === cid && (tno === undefined || q.topic_no === tno)).length;
    const old = new Map(s.catalog.filter(inGroup).map((c) => [c.chapter_id, c]));
    const after = [...save.after].sort((a, b) => a.chapter_no - b.chapter_no);

    // what is to be saved, checked whole before anything changes
    if (after.length > 99) throw new Error('The chapters to save must be a list of at most 99.');
    const twice = <T,>(xs: T[], key: (x: T) => string) => xs.find((x, i) => xs.findIndex((y) => key(y) === key(x)) !== i);
    for (const c of after) {
      const no = c.chapter_no;
      const nm = c.name.trim();
      if (!Number.isInteger(no) || no < 1 || no > 99) throw new Error(`A chapter number must be from 1 to 99 ("${nm}").`);
      if (!nm || nm.length > 120) throw new Error(`The name of chapter ${no} must be 1 to 120 characters.`);
      if (/[–—]/.test(nm)) throw new Error(`No dashes in a name ("${nm}"): use a colon or a comma.`);
      if (!c.open && !c.topics.length) throw new Error(`Chapter ${no} ("${nm}") has no topics: add them first, then fix them.`);
      const cur = c.chapter_id ? old.get(c.chapter_id) : undefined;
      if (c.chapter_id && !cur) throw new Error(`Chapter ${c.chapter_id} isn't one of the chapters of ${grp}.`);
      if (cur && cur.chapter_no !== no && count(cur.chapter_id)) {
        throw new Error(`${label(cur)} has ${many(count(cur.chapter_id))}, so its number stays: it is part of each question's ID.`);
      }
      for (const t of c.topics) {
        const tnm = t.name.trim();
        if (!Number.isInteger(t.topic_no) || t.topic_no < 1 || t.topic_no > 99) throw new Error(`A topic number must be from 1 to 99 (chapter ${no}, "${tnm}").`);
        if (!tnm || tnm.length > 120) throw new Error(`The name of topic ${t.topic_no} of chapter ${no} must be 1 to 120 characters.`);
        if (/[–—]/.test(tnm)) throw new Error(`No dashes in a name ("${tnm}"): use a colon or a comma.`);
        if (t.was !== null) {
          if (!cur || !cur.topics.some((x) => x.topic_no === t.was)) throw new Error(`Chapter ${no} has no topic ${t.was} to keep.`);
          if (t.was !== t.topic_no && count(cur.chapter_id, t.was)) {
            throw new Error(`Topic ${t.was} of ${label(cur)} has ${many(count(cur.chapter_id, t.was))}, so its number stays: it is part of each question's ID.`);
          }
        }
      }
      const sameNo = twice(c.topics, (t) => String(t.topic_no));
      if (sameNo) throw new Error(`Chapter ${no} has two topics numbered ${sameNo.topic_no}.`);
      const sameName = twice(c.topics, (t) => norm(t.name));
      if (sameName) throw new Error(`Chapter ${no} has two topics called "${sameName.name.trim()}".`);
      const sameWas = twice(c.topics.filter((t) => t.was !== null), (t) => String(t.was));
      if (sameWas) throw new Error(`Topic ${sameWas.was} of chapter ${no} is there twice.`);
    }
    const sameNo = twice(after, (c) => String(c.chapter_no));
    if (sameNo) throw new Error(`${grp} has two chapters numbered ${sameNo.chapter_no}.`);
    const sameName = twice(after, (c) => norm(c.name));
    if (sameName) throw new Error(`${grp} has two chapters called "${sameName.name.trim()}".`);
    const sameId = twice(after.filter((c) => c.chapter_id), (c) => c.chapter_id!);
    if (sameId) throw new Error(`Chapter ${sameId.chapter_id} is there twice.`);

    // worked out whole, then kept: all of it or none
    const notes: [ListChange['action'], string][] = [];
    const renames: (() => void)[] = [];
    const group: ListChapter[] = [];
    for (const cur of [...old.values()].sort((a, b) => a.chapter_no - b.chapter_no)) {
      if (after.some((c) => c.chapter_id === cur.chapter_id)) continue;
      if (count(cur.chapter_id)) throw new Error(`${label(cur)} has ${many(count(cur.chapter_id))}, so it can't be deleted. Rename it instead.`);
      notes.push(['delete', `${label(cur)} "${cur.name}" deleted.`]);
    }
    for (const c of after) {
      const cur = c.chapter_id ? old.get(c.chapter_id) : undefined;
      const nm = c.name.trim();
      const cid = chapterId(board.code, cls, subject.code, c.chapter_no)!;
      const ch: ListChapter = { chapter_id: cid, board: board.name, class: cls, subject: subject.name, chapter_no: c.chapter_no, name: nm, topics: [], open: true };
      const kept = cur?.chapter_no === c.chapter_no;
      if (!cur) notes.push(['add', `${label(ch)} "${nm}" added.`]);
      else {
        if (!kept) notes.push(['renumber', `${label(cur)} "${cur.name}" is now chapter ${c.chapter_no}.`]);
        if (cur.name !== nm) {
          notes.push(['rename', `${label(ch)}: "${cur.name}" renamed "${nm}".`]);
          renames.push(() => { for (const q of s.questions) if (q.chapter_id === cid) q.chapter = nm; });
        }
      }
      const oldTopics = cur?.topics ?? [];
      for (const o of oldTopics) {
        if (c.topics.some((t) => t.was === o.topic_no)) continue;
        const n = count(cur!.chapter_id, o.topic_no);
        if (n) throw new Error(`Topic ${o.topic_no} of ${label(ch)} has ${many(n)}, so it can't be deleted. Rename it instead.`);
        notes.push(['delete', `${label(ch)} topic ${o.topic_no} "${o.name}" deleted.`]);
      }
      for (const t of [...c.topics].sort((a, b) => a.topic_no - b.topic_no)) {
        const tnm = t.name.trim();
        const o = oldTopics.find((x) => x.topic_no === t.was);
        ch.topics.push({ topic_id: topicId(cid, t.topic_no)!, topic_no: t.topic_no, name: tnm });
        if (!o) {
          notes.push(['add', `${label(ch)}: added topic ${t.topic_no} "${tnm}".`]);
          continue;
        }
        if (o.topic_no !== t.topic_no) notes.push(['renumber', `${label(ch)} topic ${o.topic_no} "${o.name}" is now topic ${t.topic_no}.`]);
        if (o.name !== tnm) {
          notes.push(['rename', `${label(ch)} topic ${t.topic_no}: "${o.name}" renamed "${tnm}".`]);
          if (kept && o.topic_no === t.topic_no) renames.push(() => { for (const q of s.questions) if (q.chapter_id === cid && q.topic_no === t.topic_no) q.topic = tnm; });
        }
      }
      const wasOpen = cur ? cur.open ?? !cur.topics.length : true;
      ch.open = c.open || !ch.topics.length;
      if (cur && c.topics.length && c.open !== wasOpen) notes.push(['topics', `${label(ch)}: topics ${c.open ? 'opened' : 'fixed'}.`]);
      group.push(ch);
    }
    s.catalog = [...s.catalog.filter((c) => !inGroup(c)), ...group];
    for (const f of renames) f();
    for (const [action, detail] of notes) note(action, detail);
    return { changes: notes.length };
  };
  const bankOf = (qs: FakeQuestion[]): Bank => ({
    batches: s.batches.filter((b) => qs.some((q) => q.batch === b.id)),
    questions: qs.map(strip),
  });
  const approved = () => s.questions.filter((q) => q.status === 'approved');
  /** Whether Get questions gave the person this batch and the hold has not lapsed. */
  const heldByMe = (id: string) => { const c = claims.get(id); return !!c && c.reviewer === DUMMY_ME.email && Date.now() - c.at < HOLD_MS; };

  return {
    reset() { s = seed(sample); claims = new Map(); password = false; },
    noneApproved() { for (const q of s.questions) if (q.status === 'approved') { q.status = 'pending'; q.reviewedAt = null; q.reviewedBy = null; } },
    setRole(role) {
      password = role === 'reauth';
      if (role === 'reauth') return;
      const p = me();
      if (!role) s.team = s.team.filter((x) => x !== p);
      else if (p) p.role = role;
      else s.team.push({ ...DUMMY_ME, role, moderator: false, added_at: new Date().toISOString(), last_seen_at: null });
    },
    role: roleOf,

    async myRole() {
      await wait(150);
      if (password) return 'reauth';
      const p = me();
      if (p) p.last_seen_at = new Date().toISOString();
      return p?.role ?? null;
    },

    async loadCatalog() {
      await wait(150);
      need('team');
      // each topic with how many questions it has (of any status), and each chapter its approved and waiting ones, as the database says
      return structuredClone(s.catalog).map((c) => ({ ...c, questions: s.questions.filter((q) => q.chapter_id === c.chapter_id && q.status !== 'rejected').length, topics: c.topics.map((t) => ({ ...t, questions: s.questions.filter((q) => !q.demo && q.chapter_id === c.chapter_id && (q.topic_no ?? 0) === t.topic_no).length })) }));
    },

    async sendBatch(rows) {
      await wait(500);
      need('team');
      const ready = rows.filter((r) => r.chapter_id && r.chapter);
      const out: SendResult = { batchIds: [], sent: 0, already: 0 };
      for (const part of batchesOf(ready)) {
        // like the database, a batch with one bad question is refused whole, before anything is kept (new topics
        // included: they are checked against a copy of the list)
        const copy = structuredClone(s.catalog);
        for (const r of part) {
          const why = codesProblem(r) ?? onTheList(copy, r, usedBy(s)).problem;
          if (why) throw new Error(why);
        }
        // and if one can't be numbered, nothing in the batch is kept
        const kept = { questions: s.questions.length, batches: s.batches.length, catalog: structuredClone(s.catalog) };
        let r: ReturnType<typeof add>;
        try {
          r = add(s, part, DUMMY_ME);
        } catch (e) {
          s.questions.length = kept.questions;
          s.batches.length = kept.batches;
          s.catalog = kept.catalog;
          throw e;
        }
        // dummy only: what the person sends is held by them at once, so the whole loop (write, send, approve) can be tried alone.
        // The database never gives anyone their own batch.
        if (r.batchId) { out.batchIds.push(r.batchId); claims.set(r.batchId, { reviewer: DUMMY_ME.email, at: Date.now(), since: Date.now() }); }
        out.sent += r.ids.length;
        out.already += r.already;
      }
      return out;
    },

    async hasSkip() { return has.skip; },
    async hasEdit() { return has.edit; },
    /** The database's rules (games.edit_question): a waiting question in a batch the person holds, checked as a sent one. */
    async editQuestion(id: string, e: QuestionEdit) {
      await wait(150);
      need('team');
      const q = s.questions.find((x) => x.id === id);
      if (!q || q.status !== 'pending' || (roleOf() !== 'admin' && !heldByMe(q.batch))) throw new Error('This question is not waiting in a batch you were given. Press Get questions.');
      const tidy = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean);
      const question = e.question.trim(), answer = e.answer.trim(), also = tidy(e.also), wrong = tidy(e.wrong_options), fill = e.fill?.trim() || null;
      const twice = (xs: string[]) => new Set(xs.map(norm)).size !== xs.length;
      // the same two messages as games.edit_question: the table's rules, then the options
      if (question.length < 1 || question.length > 300 || answer.length < 1 || answer.length > 100 || also.length > 5 || wrong.length > 5
        || (fill && (fill.length > 300 || !/_{3,}/.test(fill) || /_{3,}[^_].*_{3,}/.test(fill)))) {
        throw new Error('The question needs 1 to 300 characters, the answer 1 to 100, at most 5 other answers and 5 wrong options, and a Fill line with exactly one ___.');
      }
      if ([...also, ...wrong].some((x) => x.length > 100 || norm(x) === norm(answer)) || twice(also) || twice(wrong)) {
        throw new Error('Each other answer and wrong option needs at most 100 characters, once, and not the answer.');
      }
      if (s.questions.some((x) => x.id !== id && x.chapter_id === q.chapter_id && x.status !== 'rejected' && norm(x.question) === norm(question))) {
        throw new Error('This chapter already has that question, waiting or approved.');
      }
      if (question === q.question && answer === q.answer && fill === q.fill && also.join('\n') === q.also.join('\n') && wrong.join('\n') === q.wrong_options.join('\n')) return;
      Object.assign(q, { question, answer, also, fill, wrong_options: wrong, edited: true });
    },
    async skipBatch(batchId: string) {
      await wait(100);
      need('team');
      const c = claims.get(batchId);
      if (c && c.reviewer === DUMMY_ME.email) claims.delete(batchId);
    },

    async loadMine() {
      await wait();
      need('team');
      return bankOf(s.questions.filter((q) => q.status === 'pending' && heldByMe(q.batch)));
    },

    async loadDecided(status, after) {
      await wait();
      need('team');
      const newest = s.questions.filter((q) => q.status === status && q.reviewedBy === DUMMY_ME.email)
        .sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? '') || b.id.localeCompare(a.id));
      const from = after ? newest.findIndex((q) => q.id === after.id) + 1 : 0;
      return bankOf(newest.slice(from, from + APPROVED_PAGE));
    },

    async saveStatus(ids, status, reason = '') {
      await wait(300);
      need('team');
      const why = reason.trim();
      if (status === 'rejected' && !why) throw new Error('Say why the question is being rejected.');
      const pick = s.questions.filter((q) => ids.includes(q.id));
      // a member never approves or sends back their own questions
      if (roleOf() === 'member' && pick.some((q) => q.teacherEmail === DUMMY_ME.email)) throw new Error("You can't approve or reject your own questions. Someone else checks them.");
      // only what they were given, or decided themselves (an admin can step in anywhere), as the database says
      if (roleOf() !== 'admin' && pick.some((q) => q.reviewedBy !== DUMMY_ME.email && !(q.status === 'pending' && claims.get(q.batch)?.reviewer === DUMMY_ME.email))) {
        throw new Error('Some of these questions are not in a batch you were given. Press Get questions.');
      }
      // a rejected question stays rejected while the same question (sent again) is waiting or approved
      const skipped = status === 'rejected' ? [] : pick.filter((t) => t.status === 'rejected' && (
        s.questions.some((x) => x.chapter_id === t.chapter_id && norm(x.question) === norm(t.question) && x.status !== 'rejected')
        || pick.some((u) => u.status === 'rejected' && u.id < t.id && u.chapter_id === t.chapter_id && norm(u.question) === norm(t.question))
      )).map((t) => t.id);
      const changed: string[] = [];
      const now = new Date().toISOString();
      for (const q of pick) {
        if (skipped.includes(q.id)) continue;
        // nothing to do when it already has this status (and this reason): its time and "seen" stay as they are
        if (q.status === status && (status !== 'rejected' || q.note === why)) continue;
        q.status = status;
        q.note = status === 'rejected' ? why : '';
        q.reviewedAt = status === 'pending' ? null : now;
        q.reviewedBy = status === 'pending' ? null : DUMMY_ME.email;
        changed.push(q.id);
      }
      const out: SaveResult = { changed, skipped };
      return out;
    },

    async claimBatches(d: ReviewerDetails, want = 3, other = false, skip: string[] = []): Promise<ClaimResult> {
      await wait(300);
      need('hod');
      const me = DUMMY_ME.email;
      const n = Math.min(Math.max(want, 1), 3);
      if (!(d.grade >= 1 && d.grade <= 12)) throw new Error('Pick your grade first.');
      if (!d.board.trim()) throw new Error('Pick your board first.');
      const fresh = (id: string) => { const c = claims.get(id); return !!c && Date.now() - c.at < HOLD_MS; };
      const waitingIn = (id: string) => s.questions.filter((q) => q.batch === id && q.status === 'pending');
      const mine = () => [...claims.entries()].filter(([id, c]) => c.reviewer === me && fresh(id) && waitingIn(id).length).map(([id]) => id);
      const have = mine().length;
      const claimed: string[] = [];
      let nextBoard: string | null = null;
      let dayLimit: number | null = null;
      if (have === 0) { // only when everything they were given is decided
        const cap = roleOf() === 'member' ? dayCap(me) : null;
        const today = cap === null ? new Set<string>() : todayBatches(me);
        // how many batches new to them today they may still be given
        let room = cap === null ? n : Math.max(cap - today.size, 0);
        const subs = d.subjects;
        /** The share of a batch's waiting questions in one of the person's subjects (the database ranks the same way). */
        const liked = (qs: BankQuestion[]) => qs.filter((q) => subs.includes(q.subject)).length / qs.length;
        const board = d.board.trim().toLowerCase();
        const free = s.batches
          .filter((b) => !s.questions.some((q) => q.batch === b.id && q.teacherEmail === me) && !fresh(b.id) && !skip.includes(b.id))
          .map((b) => ({ b, qs: waitingIn(b.id) }))
          .filter(({ qs }) => qs.length && qs.every((q) => q.class <= d.grade)); // never a class above theirs
        const top = (qs: BankQuestion[]) => Math.max(...qs.map((q) => q.class));
        // their board, their class and the ones below: the subjects they like first, then the highest class (another board: the lowest class first)
        const fits = free
          .filter(({ qs }) => qs.every((q) => q.board.toLowerCase() === board))
          .sort((x, y) => Number(today.has(y.b.id)) - Number(today.has(x.b.id)) || (other ? 0 : liked(y.qs) - liked(x.qs)) || (other ? top(x.qs) - top(y.qs) : top(y.qs) - top(x.qs)) || x.b.at.localeCompare(y.b.at))
          // one started today and let go of is already counted: it takes no room
          .filter(({ b }) => today.has(b.id) || room-- > 0)
          .slice(0, n - have);
        for (const { b } of fits) { claims.set(b.id, { reviewer: me, at: Date.now(), since: Date.now() }); claimed.push(b.id); }
        // dummy mode: nothing real left on this board, so made-up "Dummy questions" batches, endless up to Class 9, four per board from Class 10
        for (let i = 0; endless && !fits.length && i < n && i < room && (d.grade <= 9 || madeOn(board) < DUMMY_HIGH_MAX); i++) {
          const id = `D${String(++dummyIds).padStart(4, '0')}`;
          dummyMade.set(board, madeOn(board) + 1);
          const subject = d.subjects.length ? d.subjects[(dummyIds - 1) % d.subjects.length] : 'Dummy subject';
          s.batches.push({ id, at: new Date().toISOString() });
          format(DUMMY_BLOCKS).rows.forEach((r, k) => s.questions.push({
            ...r, board: d.board.trim(), class: d.grade, subject, chapter_no: null, chapter: 'Dummy questions', chapter_id: id, topic_no: 1, topic: 'Dummy questions', topic_id: `${id}T01`,
            question_no: k + 1, line: 0, end: undefined, under: undefined, id: `${id}Q${pad2(k + 1)}`, batch: id, status: 'pending', note: '', reviewedAt: null,
            teacherEmail: MEERA.email, reviewedBy: null,
          }));
          claims.set(id, { reviewer: me, at: Date.now(), since: Date.now() });
          claimed.push(id);
        }
        if (!claimed.length && cap !== null && today.size >= cap) dayLimit = cap;
        else if (!claimed.length) {
          // nothing on this board: the other board with the most batches for them is offered
          const tally = new Map<string, number>();
          for (const { qs } of free) { const bd = qs[0].board; if (qs.every((q) => q.board === bd) && bd.toLowerCase() !== board) tally.set(bd, (tally.get(bd) ?? 0) + 1); }
          nextBoard = [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
          // dummy mode: otherwise a board for their class (ICSE up to Class 10, ISC from 11) that still has made-up batches left
          if (endless && !nextBoard) nextBoard = ['CBSE', d.grade <= 10 ? 'ICSE' : 'ISC'].find((bd) => bd.toLowerCase() !== board && madeOn(bd.toLowerCase()) < DUMMY_HIGH_MAX) ?? null;
        }
      }
      return { claimed, holding: mine().sort(), nextBoard: claimed.length ? null : nextBoard, dayLimit };
    },

    async keepClaims(): Promise<string[]> {
      await wait(100);
      need('hod');
      const held: string[] = [];
      for (const [id, c] of claims) {
        if (c.reviewer !== DUMMY_ME.email || Date.now() - c.at >= HOLD_MS || Date.now() - c.since >= HOLD_MAX_MS || !s.questions.some((q) => q.batch === id && q.status === 'pending')) continue;
        c.at = Date.now();
        held.push(id);
      }
      return held.sort();
    },

    async releaseClaims(): Promise<void> {
      need('hod');
      for (const [id, c] of claims) if (c.reviewer === DUMMY_ME.email) claims.delete(id);
    },

    /** Test hook: this person's holds as if they had not been renewed for `ms` (the page was closed or left). */
    ageClaims(ms: number) { for (const c of claims.values()) c.at -= ms; },
    ageHoldsTaken(ms: number) { for (const c of claims.values()) c.since -= ms; },
    setHas(h: { skip?: boolean; edit?: boolean }) { has = { ...has, ...h }; },

    all() { return bankOf(s.questions); },

    async loadQuestionBank() {
      await wait(400);
      need('team');
      return approved().map(strip).sort(byChapterOrder);
    },

    async loadTeamActivity(): Promise<TeamActivity[]> {
      await wait();
      need('hod');
      if (roleOf() === 'member') throw new Error('Only HoDs and admins can see this.');
      const weekAgo = Date.now() - 7 * 86_400_000;
      // with a target, the first two counts are of its round, a member's own reset included (games.team_activity)
      const round = s.target ? roundOf(s.target.period, s.target.startsAt, s.target.endsAt) : null;
      const rank = { member: 0, hod: 1, admin: 2 };
      // members first, then HoDs, then admins; the moderator is left out
      return s.team.filter((p) => !p.moderator)
        .sort((a, b) => rank[a.role] - rank[b.role] || (a.name ?? a.email).localeCompare(b.name ?? b.email))
        .map((p): TeamActivity => {
          const mine = decisionsOf(p.email);
          const from = round ? Math.max(new Date(round.startsAt).getTime(), new Date((p.role === 'member' && s.own[p.email]?.resetAt) || 0).getTime()) : weekAgo;
          const till = round ? new Date(round.endsAt).getTime() : Infinity;
          const count = (status: 'approved' | 'rejected', recent: boolean) =>
            mine.filter((d) => d.status === status && (!recent || (new Date(d.at).getTime() >= from && new Date(d.at).getTime() < till))).length;
          return { since: round ? new Date(from).toISOString() : null, email: p.email, name: p.name, role: p.role, moderator: p.moderator, approvedWeek: count('approved', true), rejectedWeek: count('rejected', true), approvedAll: count('approved', false), rejectedAll: count('rejected', false) };
        });
    },

    async loadTarget(): Promise<Target | null> {
      await wait();
      need('team');
      return targetNow();
    },

    async setTarget(unit, amount, period, endsAt, reset, startsAt = null) {
      await wait();
      need('team');
      if (roleOf() === 'member') throw new Error("Only HoDs and admins can set the team's target.");
      if (!Number.isInteger(amount) || amount < 1 || amount > 10_000) throw new Error('The target needs a number from 1 to 10000.');
      if (period === 'date' && !endsAt) throw new Error('Type the date the target ends.');
      if (startsAt && (new Date(startsAt).getTime() < Date.now() - 3 * 86_400_000 || new Date(startsAt).getTime() > Date.now() + 8 * 86_400_000))
        throw new Error('The target can start up to 2 days ago or in the next few days.');
      const start = startsAt ? new Date(startsAt) : reset || !s.target ? new Date() : new Date(s.target.startsAt);
      // a 7 day or 1 month target keeps its first end here and starts again by itself (roundOf), as in the database
      const fin = period === 'date' ? new Date(endsAt!) : new Date(endFor(period, start.getTime(), '', start.getTime())!);
      if (period === 'date' && fin.getTime() <= Math.max(Date.now(), start.getTime())) throw new Error('That end date has already passed. Choose a later one.');
      if (period === 'date' && fin.getTime() > Date.now() + 366 * 86_400_000) throw new Error('The end date can be at most a year away.');
      s.target = { unit, amount, period, startsAt: start.toISOString(), endsAt: fin.toISOString(), setBy: DUMMY_ME.email };
      return targetNow()!;
    },

    async loadAllRejected() {
      await wait();
      need('team');
      if (roleOf() !== 'admin') throw new Error('Only admins can see every rejected question.');
      // as games.all_rejected: everyone's, newest first, each saying whether one with the same words was sent again
      const all = s.questions.filter((q) => q.status === 'rejected')
        .sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? '') || b.id.localeCompare(a.id));
      const bank = bankOf(all);
      bank.questions.forEach((q) => { if (s.questions.some((y) => y.chapter_id === q.chapter_id && y.status !== 'rejected' && norm(y.question) === norm(q.question))) q.resent = true; });
      return bank;
    },
    async loadWaiting(chapters: string[]) {
      await wait();
      need('team');
      if (roleOf() !== 'admin') throw new Error('Only admins can see the waiting questions.');
      const want = new Set(chapters);
      return s.questions.filter((q) => q.status === 'pending' && want.has(q.chapter_id))
        .map((q) => ({ chapter_id: q.chapter_id, question: q.question, answer: q.answer, also: q.also ?? [] }));
    },
    async loadLeaderboard() {
      await wait();
      need('team');
      // as games.leaderboard: this round of the target, members only; with none, everyone's batches of the last 7 days
      const now = targetNow();
      const t: FakeTarget = now
        ? { unit: now.unit, amount: now.amount, period: now.period, startsAt: now.startsAt, endsAt: now.endsAt, setBy: '' }
        : { unit: 'batches', amount: 1, period: 'date', startsAt: new Date(Date.now() - 7 * 86_400_000).toISOString(), endsAt: new Date(8.64e15).toISOString(), setBy: '' };
      const people = s.team.filter((p) => !p.moderator && (!now || p.role === 'member'))
        .map((p) => ({ name: p.name ?? 'A team member', batches: targetDone(p.email, { ...t, unit: 'batches' }), questions: targetDone(p.email, { ...t, unit: 'questions' }), me: p.email === DUMMY_ME.email, amount: now ? s.own[p.email]?.amount ?? s.target!.amount : null }))
        .filter((p) => p.questions > 0) // at least one question checked, or not on the board (owner, 26 December 2026)
        .sort((a, b) => b.questions - a.questions || b.batches - a.batches || a.name.localeCompare(b.name));
      return { unit: t.unit, amount: now ? s.target!.amount : null, startsAt: t.startsAt, endsAt: now ? now.endsAt : null, people };
    },
    async loadChecked() {
      await wait();
      need('team');
      // the same counting as the target (games.my_checked): batches, the last 7 days
      return targetDone(DUMMY_ME.email, { unit: 'batches', amount: 1, period: 'date', startsAt: new Date(Date.now() - 7 * 86_400_000).toISOString(), endsAt: new Date(8.64e15).toISOString(), setBy: '' });
    },
    async clearTarget() {
      await wait();
      need('team');
      if (roleOf() === 'member') throw new Error("Only HoDs and admins can set the team's target.");
      s.target = null;
      s.dayLimit = null;
      s.own = {};
    },

    async hasLimits() { return true; },
    async setDayLimit(max) {
      await wait();
      need('team');
      if (roleOf() === 'member') throw new Error("Only HoDs and admins can set the team's target.");
      checkMax(max);
      s.dayLimit = max;
      return targetNow();
    },
    setMemberTarget: (email, amount, max) => forMember(email, (mail) => {
      if (amount !== null && (!Number.isInteger(amount) || amount < 1 || amount > 10_000)) throw new Error('The target needs a number from 1 to 10000.');
      checkMax(max);
      s.own[mail] = { resetAt: s.own[mail]?.resetAt ?? null, amount, max };
    }),
    resetMember: (email) => forMember(email, (mail) => { s.own[mail] = { amount: null, max: null, ...s.own[mail], resetAt: new Date().toISOString() }; }),

    async loadPeople() {
      await wait();
      need('admin');
      const rank = { admin: 0, hod: 1, member: 2 };
      return [...s.team].sort((a, b) => Number(b.moderator) - Number(a.moderator) || rank[a.role] - rank[b.role] || (a.name ?? a.email).localeCompare(b.name ?? b.email));
    },

    async setPersonRole(email, role) {
      await wait();
      need('admin');
      const mail = email.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) throw new Error("That doesn't look like an email address.");
      if (mail === DUMMY_ME.email && role !== 'admin') throw new Error("You can't take away your own admin role.");
      const p = s.team.find((x) => x.email === mail);
      if (p?.moderator && role !== 'admin') throw new Error('The moderator stays an admin.');
      if (p) p.role = role;
      else s.team.push({ email: mail, name: null, role, moderator: false, added_at: new Date().toISOString(), last_seen_at: null });
    },

    async removePerson(email) {
      await wait();
      need('admin');
      const mail = email.trim().toLowerCase();
      if (mail === DUMMY_ME.email) throw new Error("You can't remove yourself.");
      if (s.team.find((x) => x.email === mail)?.moderator) throw new Error("The moderator can't be removed.");
      s.team = s.team.filter((x) => x.email !== mail);
    },

    // ---------------------------------------------------------------- the list, for admins, by the database's rules

    async loadList(): Promise<AdminList> {
      await wait(200);
      need('admin');
      const count = (cid: string, tno?: number) => s.questions.filter((q) => q.chapter_id === cid && (tno === undefined || q.topic_no === tno)).length;
      const chapters = [...s.catalog].sort((a, b) => a.board.localeCompare(b.board) || a.class - b.class || a.subject.localeCompare(b.subject) || a.chapter_no - b.chapter_no)
        .map((c) => ({ ...structuredClone(c), open: c.open ?? !c.topics.length, questions: count(c.chapter_id), topics: c.topics.map((t) => ({ ...t, questions: count(c.chapter_id, t.topic_no) })) }));
      return { chapters, log: structuredClone(s.log.slice(-30).reverse()) };
    },

    async saveChapters(save: ListSave | ListSave[]) {
      await wait(400);
      need('admin');
      if (!Array.isArray(save)) return saveOne(save);
      // several subjects (Bulk add): all of them, or none
      if (!save.length || save.length > 200) throw new Error('Save between 1 and 200 subjects at a time.');
      const kept = { catalog: structuredClone(s.catalog), questions: structuredClone(s.questions), log: structuredClone(s.log) };
      try {
        let changes = 0;
        for (const one of save) changes += saveOne(one).changes;
        return { changes };
      } catch (e) {
        Object.assign(s, kept);
        throw e;
      }
    },

    async topicQuestions(chapterId_, topicNo) {
      await wait(300);
      need('admin');
      const all = s.questions.filter((q) => q.chapter_id === chapterId_ && (q.topic_no ?? 0) === (topicNo ?? 0)).sort((a, b) => a.question_no - b.question_no);
      return { total: all.length, questions: all.slice(0, TOPIC_QUESTIONS_MAX).map((q) => ({ question_id: q.id, question: q.question, answer: q.answer, status: q.status })) };
    },
  };
}
