/** Exam boards supported by the shared subject catalogue. */
export type Board = 'Cambridge' | 'Edexcel' | 'AQA' | 'OCR' | 'Other'

/** Commonly tracked qualification boards. */
export const BOARDS: Board[] = ['Cambridge', 'Edexcel', 'AQA', 'OCR', 'Other']

/** Qualification level: OL = O Level / IGCSE / GCSE, IAL = A Level. */
export type Level = 'OL' | 'IAL'
export type LevelTag = 'IGCSE' | 'GCSE' | 'IAL' | 'A-level' | 'O Level'

export const LEVELS: Level[] = ['OL', 'IAL']

export type SubjectCategory =
  | 'Sciences'
  | 'Math'
  | 'Humanities'
  | 'Languages'
  | 'Arts'
  | 'Tech'
  | 'Business'
  | 'PE'

export const CATEGORIES: { id: SubjectCategory | 'All'; label: string; icon: string }[] = [
  { id: 'All', label: 'All', icon: 'Globe' },
  { id: 'Sciences', label: 'Sciences', icon: 'FlaskConical' },
  { id: 'Math', label: 'Math', icon: 'Calculator' },
  { id: 'Humanities', label: 'Humanities', icon: 'Landmark' },
  { id: 'Languages', label: 'Languages', icon: 'Languages' },
  { id: 'Arts', label: 'Arts', icon: 'Palette' },
  { id: 'Tech', label: 'Tech', icon: 'Cpu' },
  { id: 'Business', label: 'Business', icon: 'Briefcase' },
  { id: 'PE', label: 'PE', icon: 'Activity' },
]

export const levelLabel = (l: Level) =>
  l === 'OL' ? 'OL — O Level / IGCSE' : 'IAL — A Level'

export interface SyllabusSeed {
  name: string
  code: string
  board: Board
  level: Level
  levelTag: LevelTag
  category: SubjectCategory
  url: string
  topics: string[]
}

export const SYLLABUS_SEEDS: SyllabusSeed[] = [
  {
    "name": "Accounting – Unit 1",
    "code": "WAC11",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/accounting-2015.html",
    "topics": [
      "The Accounting System and Principles",
      "Control Procedures and Trial Balance",
      "Financial Statements of Sole Traders and Partnerships",
      "Financial Statements of Limited Companies",
      "Analysis and Interpretation of Financial Statements",
      "Budgeting and Financial Planning",
      "Cost Accounting and Marginal Costing",
      "Standard Costing and Variance Analysis"
    ]
  },
  {
    "name": "Accounting",
    "code": "7127",
    "board": "AQA",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Business",
    "url": "https://www.aqa.org.uk/subjects/accounting/as-and-a-level/accounting-7127",
    "topics": [
      "An introduction to the role of the accountant",
      "Types of business organisation",
      "The double-entry model and verification",
      "Accounting concepts used in financial statements",
      "Preparation of financial statements of sole traders",
      "Internal control and accounting techniques",
      "Financial statements of limited companies",
      "Accounting for organizations with incomplete records",
      "Budgeting, marginal costing and decision making",
      "Standard costing and capital investment appraisal"
    ]
  },
  {
    "name": "Accounting",
    "code": "0452",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-accounting-0452/",
    "category": "Business",
    "topics": [
      "The fundamentals of accounting",
      "Sources and recording of data",
      "Verification of accounting records",
      "Accounting procedures (depreciation & accruals)",
      "Preparation of financial statements",
      "Analysis and interpretation",
      "Accounting principles and policies"
    ]
  },
  {
    "name": "Accounting",
    "code": "9706",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-accounting-9706/",
    "topics": [
      "The accounting system and double-entry",
      "Financial accounting: non-current assets & depreciation",
      "Financial statements for partnerships & limited companies",
      "Accounting for non-profit organisations",
      "Cost and management accounting",
      "Marginal costing and cost-volume-profit analysis",
      "Budgeting, cash flow forecasting and variances",
      "Standard costing and investment appraisal"
    ]
  },
  {
    "name": "Accounting",
    "code": "7707",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "O Level",
    "category": "Business",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-o-level-accounting-7707/",
    "topics": [
      "The fundamentals of accounting",
      "Sources and recording of data",
      "Verification of accounting records",
      "Accounting procedures",
      "Preparation of financial statements (sole traders & clubs)",
      "Analysis and interpretation of accounts",
      "Accounting principles and ethics"
    ]
  },
  {
    "name": "Accounting (9-1)",
    "code": "0985",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Business",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-accounting-9-1-0985/",
    "topics": [
      "The fundamentals of accounting",
      "Sources and recording of business data",
      "Verification of accounting records (trial balance & suspense)",
      "Accounting adjustments and procedures",
      "Financial statements of sole traders and partnerships",
      "Accounting ratios and performance evaluation",
      "Accounting policies and conventions"
    ]
  },
  {
    "name": "Accounting",
    "code": "4AC1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/international-gcse-accounting-2017.html",
    "topics": [
      "The Accounting Framework",
      "Books of Original Entry and Ledger Accounts",
      "Verification of Accounting Records",
      "Financial Statements of Sole Traders",
      "Financial Statements of Partnerships and Manufacturers",
      "Accounting for Incomplete Records and Non-Profit Entities",
      "Calculation and Interpretation of Accounting Ratios"
    ]
  },
  {
    "name": "Business Studies",
    "code": "0450",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Business",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-business-studies-0450/",
    "topics": [
      "Understanding business activity",
      "People in business",
      "Marketing",
      "Operations management",
      "Financial information and decisions",
      "External influences on business activity"
    ]
  },
  {
    "name": "Business Studies (9-1)",
    "code": "0986",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Business",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-business-studies-9-1-0986/",
    "topics": [
      "Understanding business activity",
      "People in business and motivation",
      "Marketing mix and market research",
      "Operations and production methods",
      "Finance, cash flow and accounts",
      "External influences, law and economics"
    ]
  },
  {
    "name": "Business",
    "code": "9609",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-business-9609/",
    "topics": [
      "Business and its environment",
      "Human resource management",
      "Marketing",
      "Operations management",
      "Finance and accounting",
      "Strategic management"
    ]
  },
  {
    "name": "Business",
    "code": "4BS1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/international-gcse-business-2017.html",
    "topics": [
      "Business activity and influences on business",
      "People in business and organisation",
      "Business finance and accounting",
      "Marketing and consumer behaviour",
      "Business operations and logistics"
    ]
  },
  {
    "name": "Business – Unit 1",
    "code": "WBS11",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/business-2018.html",
    "topics": [
      "Marketing and people",
      "Managing business activities",
      "Business decisions and strategy",
      "Global business environment"
    ]
  },
  {
    "name": "Business",
    "code": "8132",
    "board": "AQA",
    "level": "OL",
    "levelTag": "GCSE",
    "category": "Business",
    "url": "https://www.aqa.org.uk/subjects/business/gcse/business-8132",
    "topics": [
      "Business in the real world",
      "Influences on business",
      "Business operations",
      "Human resources",
      "Marketing",
      "Finance"
    ]
  },
  {
    "name": "Business",
    "code": "7132",
    "board": "AQA",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Business",
    "url": "https://www.aqa.org.uk/subjects/business/as-and-a-level/business-7131-7132",
    "topics": [
      "What is business and managers",
      "Marketing and operational decisions",
      "Financial and HR decisions",
      "Analysing strategic position of business",
      "Choosing strategic direction & methods",
      "Managing strategic change"
    ]
  },
  {
    "name": "Business",
    "code": "H431",
    "board": "OCR",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Business",
    "url": "https://www.ocr.org.uk/qualifications/as-and-a-level/business-h031-h431/",
    "topics": [
      "Operating in a local business environment",
      "The UK business environment",
      "The global business environment"
    ]
  },
  {
    "name": "Economics",
    "code": "0455",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Business",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-economics-0455/",
    "topics": [
      "The basic economic problem",
      "The allocation of resources (demand & supply)",
      "Microeconomic decision makers",
      "Government and the macroeconomy",
      "Economic development",
      "International trade and globalisation"
    ]
  },
  {
    "name": "Economics (9-1)",
    "code": "0987",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Business",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-economics-9-1-0987/",
    "topics": [
      "The basic economic problem",
      "Price determination and price mechanism",
      "Consumers, workers and trade unions",
      "Macroeconomic aims of government",
      "Living standards, poverty and population",
      "Globalisation, trade and exchange rates"
    ]
  },
  {
    "name": "Economics",
    "code": "9708",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-economics-9708/",
    "topics": [
      "Basic economic ideas and resource allocation",
      "The price system and the microeconomy",
      "Government microeconomic intervention",
      "The macroeconomy (inflation, employment, BOP)",
      "Government macro intervention and policies",
      "Economic growth and international trade"
    ]
  },
  {
    "name": "Economics",
    "code": "4EC1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/international-gcse-economics-2017.html",
    "topics": [
      "Market systems and resource allocation",
      "Business economics and production",
      "Government and the economy",
      "The global economy and trade"
    ]
  },
  {
    "name": "Economics – Unit 1",
    "code": "WEC11",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/economics-2018.html",
    "topics": [
      "Markets in action and market failure",
      "Macroeconomic performance and policy",
      "Business behaviour and labour markets",
      "A global perspective and development"
    ]
  },
  {
    "name": "Economics",
    "code": "8136",
    "board": "AQA",
    "level": "OL",
    "levelTag": "GCSE",
    "category": "Business",
    "url": "https://www.aqa.org.uk/subjects/economics/gcse/economics-8136",
    "topics": [
      "Economic foundations and markets",
      "Market failure and government intervention",
      "National and international economy",
      "Economic policy and trade"
    ]
  },
  {
    "name": "Economics",
    "code": "7136",
    "board": "AQA",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Business",
    "url": "https://www.aqa.org.uk/subjects/economics/as-and-a-level/economics-7135-7136",
    "topics": [
      "Individuals, firms, markets and market failure",
      "The national and international economy",
      "Economic methodology and the economic problem",
      "Market structures, monopoly and contestability",
      "Monetary and fiscal policy",
      "Trade, exchange rates and globalisation"
    ]
  },
  {
    "name": "Economics",
    "code": "H460",
    "board": "OCR",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Business",
    "url": "https://www.ocr.org.uk/qualifications/as-and-a-level/economics-h060-h460/",
    "topics": [
      "Microeconomics: resource allocation and market failure",
      "Macroeconomics: growth, inflation, policy and finance",
      "Themes in economics and global trade"
    ]
  },
  {
    "name": "Biology",
    "code": "0610",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-biology-0610/",
    "topics": [
      "Characteristics of living organisms",
      "Organisation of the organism",
      "Movement in and out of cells",
      "Biological molecules",
      "Enzymes",
      "Plant nutrition",
      "Human nutrition",
      "Transport in plants",
      "Transport in animals",
      "Diseases and immunity",
      "Gas exchange in humans",
      "Respiration",
      "Excretion in humans",
      "Coordination and response",
      "Drugs",
      "Reproduction",
      "Inheritance",
      "Variation and selection",
      "Organisms and their environment",
      "Biotechnology and genetic engineering"
    ]
  },
  {
    "name": "Biology (9-1)",
    "code": "0970",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-biology-9-1-0970/",
    "topics": [
      "Cell structure and organisation",
      "Diffusion, osmosis and active transport",
      "Biological molecules and enzymes",
      "Plant and human nutrition",
      "Transport in plants and animals",
      "Gas exchange and respiration",
      "Coordination, hormones and homeostasis",
      "Reproduction, genetics and evolution",
      "Ecology, conservation and human impact"
    ]
  },
  {
    "name": "Biology",
    "code": "9700",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-biology-9700/",
    "topics": [
      "Cell structure and microscopy",
      "Biological molecules and water",
      "Enzymes and enzyme action",
      "Cell membranes and transport",
      "The mitotic cell cycle",
      "Nucleic acids and protein synthesis",
      "Transport in plants (xylem & phloem)",
      "Transport in mammals and the cardiac cycle",
      "Gas exchange and smoking",
      "Infectious diseases and immunity",
      "Energy and respiration",
      "Photosynthesis (light-dependent & Calvin cycle)",
      "Homeostasis and the endocrine system",
      "Coordination: nervous impulses & synapses",
      "Inheritance and gene technology",
      "Selection and evolution",
      "Biodiversity, classification and conservation"
    ]
  },
  {
    "name": "Biology",
    "code": "5090",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "O Level",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-o-level-biology-5090/",
    "topics": [
      "Cells and cell processes",
      "Plant nutrition and transport",
      "Animal nutrition, circulation and respiration",
      "Excretion, coordination and homeostasis",
      "Reproduction in plants and humans",
      "Genetics, variation and ecology"
    ]
  },
  {
    "name": "Biology",
    "code": "4BI1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/international-gcse-biology-2017.html",
    "topics": [
      "The nature and variety of living organisms",
      "Structures and functions in living organisms",
      "Reproduction and inheritance",
      "Ecology and the environment",
      "Use of biological resources"
    ]
  },
  {
    "name": "Biology – Unit 1",
    "code": "WBI11",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/biology-2018.html",
    "topics": [
      "Molecules, diet, transport and health",
      "Cells, development, biodiversity and conservation",
      "Energy, environment, microbiology and immunity",
      "Respiration, coordination and gene technology"
    ]
  },
  {
    "name": "Biology",
    "code": "8461",
    "board": "AQA",
    "level": "OL",
    "levelTag": "GCSE",
    "category": "Sciences",
    "url": "https://www.aqa.org.uk/subjects/science/gcse/biology-8461",
    "topics": [
      "Cell biology",
      "Organisation",
      "Infection and response",
      "Bioenergetics",
      "Homeostasis and response",
      "Inheritance, variation and evolution",
      "Ecology"
    ]
  },
  {
    "name": "Biology",
    "code": "7402",
    "board": "AQA",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Sciences",
    "url": "https://www.aqa.org.uk/subjects/science/as-and-a-level/biology-7401-7402",
    "topics": [
      "Biological molecules",
      "Cells, viruses and reproduction of living systems",
      "Organisms exchange substances with environment",
      "Genetic information, variation and relationships",
      "Energy transfers in and between organisms",
      "Organisms respond to changes in environments",
      "Genetics, populations, evolution and ecosystems",
      "The control of gene expression"
    ]
  },
  {
    "name": "Biology A",
    "code": "H420",
    "board": "OCR",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Sciences",
    "url": "https://www.ocr.org.uk/qualifications/as-and-a-level/biology-a-h020-h420/",
    "topics": [
      "Development of practical skills in biology",
      "Foundations in biology",
      "Exchange and transport",
      "Biodiversity, evolution and disease",
      "Communication, homeostasis and energy",
      "Genetics, evolution and ecosystems"
    ]
  },
  {
    "name": "Chemistry",
    "code": "0620",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-chemistry-0620/",
    "topics": [
      "States of matter",
      "Atoms, elements and compounds",
      "Stoichiometry and mole concept",
      "Electrochemistry",
      "Chemical energetics",
      "Chemical reactions and rates",
      "Acids, bases and salts",
      "The Periodic Table",
      "Metals and extraction",
      "Chemistry of the environment",
      "Organic chemistry (alkanes, alkenes, polymers)",
      "Experimental techniques and chemical analysis"
    ]
  },
  {
    "name": "Chemistry (9-1)",
    "code": "0971",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-chemistry-9-1-0971/",
    "topics": [
      "Particulate nature of matter",
      "Atomic structure and chemical bonding",
      "Quantitative chemistry and formulas",
      "Redox and electrolysis",
      "Energy changes and reversibility",
      "Acids, bases, oxides and salts",
      "Periodic trends and group properties",
      "Hydrocarbons, alcohols and synthetic polymers"
    ]
  },
  {
    "name": "Chemistry",
    "code": "9701",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-chemistry-9701/",
    "topics": [
      "Atoms, molecules and stoichiometry",
      "Atomic structure and electron configurations",
      "Chemical bonding and intermolecular forces",
      "States of matter and ideal gas equation",
      "Chemical energetics (Hess cycle)",
      "Electrochemistry and standard electrode potentials",
      "Equilibria (Kc, Kp, pH and buffers)",
      "Reaction kinetics and rate equations",
      "The Periodic Table: Group 2, Group 17, Transition elements",
      "Nitrogen and sulfur compounds",
      "Introduction to organic chemistry & isomerism",
      "Hydrocarbons (alkanes, alkenes, arenes)",
      "Halogen compounds and substitution/elimination",
      "Hydroxy compounds, carbonyls and carboxylic acids",
      "Nitrogen compounds (amines, amides, amino acids)",
      "Polymerisation and analytical techniques (NMR, IR, MS)"
    ]
  },
  {
    "name": "Chemistry",
    "code": "5070",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "O Level",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-o-level-chemistry-5070/",
    "topics": [
      "Experimental chemistry",
      "The particulate nature of matter",
      "Formulae, stoichiometry and the mole concept",
      "Electrolysis and energy from chemicals",
      "Chemical reactions, rates and redox",
      "Acids, bases and salts",
      "The Periodic Table and metals",
      "Organic chemistry and environmental chemistry"
    ]
  },
  {
    "name": "Chemistry",
    "code": "4CH1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/international-gcse-chemistry-2017.html",
    "topics": [
      "Principles of chemistry",
      "Inorganic chemistry",
      "Physical chemistry",
      "Organic chemistry"
    ]
  },
  {
    "name": "Chemistry – Unit 1",
    "code": "WCH11",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/chemistry-2018.html",
    "topics": [
      "Structure, bonding and introduction to organic chemistry",
      "Energetics, group chemistry, halogenoalkanes and alcohols",
      "Kinetics, equilibria and organic chemistry",
      "Rates, equilibria and further organic chemistry"
    ]
  },
  {
    "name": "Chemistry",
    "code": "8462",
    "board": "AQA",
    "level": "OL",
    "levelTag": "GCSE",
    "category": "Sciences",
    "url": "https://www.aqa.org.uk/subjects/science/gcse/chemistry-8462",
    "topics": [
      "Atomic structure and the periodic table",
      "Bonding, structure, and the properties of matter",
      "Quantitative chemistry",
      "Chemical changes",
      "Energy changes",
      "The rate and extent of chemical change",
      "Organic chemistry",
      "Chemical analysis",
      "Chemistry of the atmosphere",
      "Using resources"
    ]
  },
  {
    "name": "Chemistry",
    "code": "7405",
    "board": "AQA",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Sciences",
    "url": "https://www.aqa.org.uk/subjects/science/as-and-a-level/chemistry-7404-7405",
    "topics": [
      "Physical chemistry (atomic, energetics, kinetics, equilibria)",
      "Inorganic chemistry (Periodicity, Group 2, Group 7, Transition)",
      "Organic chemistry (alkanes, haloalkanes, carbonyls, aromatics)",
      "Organic synthesis and analytical spectroscopy"
    ]
  },
  {
    "name": "Chemistry A",
    "code": "H432",
    "board": "OCR",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Sciences",
    "url": "https://www.ocr.org.uk/qualifications/as-and-a-level/chemistry-a-h032-h432/",
    "topics": [
      "Development of practical skills in chemistry",
      "Foundations in chemistry",
      "Periodic table and energy",
      "Core organic chemistry",
      "Physical chemistry and transition elements",
      "Organic chemistry and analysis"
    ]
  },
  {
    "name": "Physics",
    "code": "0625",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-physics-0625/",
    "topics": [
      "Motion, forces and energy",
      "Thermal physics",
      "Waves (light and sound)",
      "Electricity and magnetism",
      "Nuclear physics",
      "Space physics"
    ]
  },
  {
    "name": "Physics (9-1)",
    "code": "0972",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-physics-9-1-0972/",
    "topics": [
      "Kinematics, dynamics and momentum",
      "Pressure, work, power and energy resources",
      "Thermal properties and heat transfer",
      "Wave properties, reflection and refraction",
      "Current, voltage, resistance and circuits",
      "Electromagnetic effects and induction",
      "Atomic model and radioactivity",
      "Earth and the Solar System"
    ]
  },
  {
    "name": "Physics",
    "code": "9702",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-physics-9702/",
    "topics": [
      "Physical quantities and units",
      "Kinematics and projectile motion",
      "Dynamics, momentum and Newton laws",
      "Forces, density and pressure",
      "Work, energy and power",
      "Deformation of solids and Hooke law",
      "Waves, superposition and stationary waves",
      "Electricity and DC circuits",
      "Particle physics and quantum phenomena",
      "Circular motion and gravitation",
      "Oscillations and simple harmonic motion",
      "Thermal physics and ideal gases",
      "Electric fields and capacitance",
      "Magnetic fields and electromagnetic induction",
      "Alternating currents and rectification",
      "Quantum physics and wave-particle duality",
      "Nuclear physics, mass defect and decay",
      "Medical physics (ultrasound, X-rays, PET)",
      "Astronomy and cosmology (Hubble law)"
    ]
  },
  {
    "name": "Physics",
    "code": "5054",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "O Level",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-o-level-physics-5054/",
    "topics": [
      "Motion, forces and energy",
      "Thermal physics",
      "Waves (light, sound, electromagnetic)",
      "Electricity and magnetism",
      "Nuclear physics and radioactivity",
      "Space physics"
    ]
  },
  {
    "name": "Physics",
    "code": "4PH1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/international-gcse-physics-2017.html",
    "topics": [
      "Forces and motion",
      "Electricity",
      "Waves",
      "Energy resources and energy transfers",
      "Solids, liquids and gases",
      "Magnetism and electromagnetism",
      "Radioactivity and particles",
      "Astrophysics"
    ]
  },
  {
    "name": "Physics – Unit 1",
    "code": "WPH11",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/physics-2018.html",
    "topics": [
      "Mechanics and materials",
      "Waves and electricity",
      "Fields, further mechanics and thermal physics",
      "Nuclear and particle physics, thermodynamics"
    ]
  },
  {
    "name": "Physics",
    "code": "8463",
    "board": "AQA",
    "level": "OL",
    "levelTag": "GCSE",
    "category": "Sciences",
    "url": "https://www.aqa.org.uk/subjects/science/gcse/physics-8463",
    "topics": [
      "Energy",
      "Electricity",
      "Particle model of matter",
      "Atomic structure",
      "Forces",
      "Waves",
      "Magnetism and electromagnetism",
      "Space physics"
    ]
  },
  {
    "name": "Physics",
    "code": "7408",
    "board": "AQA",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Sciences",
    "url": "https://www.aqa.org.uk/subjects/science/as-and-a-level/physics-7407-7408",
    "topics": [
      "Measurements and their errors",
      "Particles and radiation",
      "Waves and optics",
      "Mechanics and materials",
      "Electricity",
      "Further mechanics and thermal physics",
      "Fields and their consequences",
      "Nuclear physics and astrophysics"
    ]
  },
  {
    "name": "Physics A",
    "code": "H433",
    "board": "OCR",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Sciences",
    "url": "https://www.ocr.org.uk/qualifications/as-and-a-level/physics-a-h156-h556/",
    "topics": [
      "Development of practical skills in physics",
      "Foundations of physics",
      "Forces and motion",
      "Electrons, waves and photons",
      "Newtonian world and astrophysics",
      "Particles and medical physics"
    ]
  },
  {
    "name": "Combined Science",
    "code": "0653",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-science-combined-0653/",
    "topics": [
      "Biology: Cells, organisms, enzymes, nutrition & genetics",
      "Chemistry: Atoms, bonding, reactions, acids & organics",
      "Physics: Forces, energy, heat, waves & circuits"
    ]
  },
  {
    "name": "Combined Science: Trilogy",
    "code": "8464",
    "board": "AQA",
    "level": "OL",
    "levelTag": "GCSE",
    "category": "Sciences",
    "url": "https://www.aqa.org.uk/subjects/science/gcse/combined-science-trilogy-8464",
    "topics": [
      "Biology: Cell biology, organisation, infection & bioenergetics",
      "Chemistry: Bonding, quantitative, chemical changes & organic",
      "Physics: Energy, electricity, particle model & forces"
    ]
  },
  {
    "name": "Environmental Management",
    "code": "0680",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-environmental-management-0680/",
    "topics": [
      "Rocks and minerals and their exploitation",
      "Energy and the environment",
      "Agriculture and the environment",
      "Water and its management",
      "Oceans and fisheries",
      "Managing natural hazards",
      "The atmosphere and human activities",
      "Human population and ecosystems"
    ]
  },
  {
    "name": "Marine Science",
    "code": "9693",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-marine-science-9693/",
    "topics": [
      "Water and the ocean environment",
      "Earth processes and marine ecosystems",
      "Marine conservation and biodiversity",
      "Physiology of marine organisms",
      "Fisheries management and aquaculture",
      "Human impact on marine environments"
    ]
  },
  {
    "name": "Mathematics",
    "code": "0580",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Math",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-mathematics-0580/",
    "topics": [
      "Number and calculations",
      "Algebra and graphs",
      "Coordinate geometry",
      "Geometry of shapes and angles",
      "Mensuration (perimeter, area, volume)",
      "Trigonometry (SOHCAHTOA, sine & cosine rules)",
      "Vectors and transformations",
      "Probability",
      "Statistics (mean, median, histograms, cumulative frequency)"
    ]
  },
  {
    "name": "Mathematics (9-1)",
    "code": "0980",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Math",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-mathematics-9-1-0980/",
    "topics": [
      "Numbers, fractions and standard form",
      "Sequences, functions and algebra",
      "Linear and quadratic equations & inequalities",
      "Circle theorems and geometric proofs",
      "Trigonometry in 2D and 3D",
      "Matrix transformations and vector geometry",
      "Conditional probability and tree diagrams",
      "Statistical distributions and box plots"
    ]
  },
  {
    "name": "Mathematics",
    "code": "9709",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Math",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-mathematics-9709/",
    "topics": [
      "Pure 1: Quadratics, functions & coordinate geometry",
      "Pure 1: Trigonometry, series & differentiation/integration",
      "Pure 2/3: Algebra, logarithms & trigonometry identities",
      "Pure 3: Further calculus, vectors & differential equations",
      "Pure 3: Complex numbers & numerical solutions",
      "Mechanics: Kinematics of motion in a straight line",
      "Mechanics: Forces, equilibrium & Newton laws of motion",
      "Mechanics: Energy, work, power & momentum",
      "Probability & Stats 1: Data representation, permutations & probability",
      "Probability & Stats 1: Discrete random variables & normal distribution",
      "Probability & Stats 2: Poisson, continuous distributions & hypothesis testing"
    ]
  },
  {
    "name": "Mathematics",
    "code": "4024",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "O Level",
    "category": "Math",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-o-level-mathematics-syllabus-d-4024/",
    "topics": [
      "Number and language of arithmetic",
      "Algebra, equations and inequalities",
      "Coordinate geometry and functions",
      "Geometry, mensuration and symmetry",
      "Trigonometry and bearings",
      "Vectors, transformations and matrices",
      "Statistics and probability"
    ]
  },
  {
    "name": "Mathematics – Additional",
    "code": "0606",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Math",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-mathematics-additional-0606/",
    "topics": [
      "Functions and quadratic expressions",
      "Equations, inequalities and indices",
      "Factors of polynomials",
      "Simultaneous equations and matrices",
      "Logarithmic and exponential functions",
      "Straight line graphs and linear law",
      "Coordinate geometry of circles",
      "Circular measure (radians)",
      "Trigonometry (identities and equations)",
      "Permutations and combinations",
      "Binomial theorem",
      "Differentiation (product, quotient, chain rule)",
      "Integration and area under curves",
      "Kinematics in calculus"
    ]
  },
  {
    "name": "Further Mathematics",
    "code": "9231",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Math",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-mathematics-further-9231/",
    "topics": [
      "Further Pure 1: Roots of polynomials, summation of series & matrices",
      "Further Pure 1: Polar coordinates, proof by induction & vectors",
      "Further Pure 2: Hyperbolic functions, matrices & differential equations",
      "Further Mechanics: Projectiles, equilibrium & circular motion",
      "Further Probability & Stats: Continuous distributions & hypothesis tests"
    ]
  },
  {
    "name": "Mathematics A",
    "code": "4MA1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Math",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/international-gcse-mathematics-a-2016.html",
    "topics": [
      "Numbers and the number system",
      "Equations, formulae and identities",
      "Sequences, functions and graphs",
      "Geometry and trigonometry",
      "Vectors and transformation geometry",
      "Statistics and probability"
    ]
  },
  {
    "name": "Further Pure Mathematics",
    "code": "4PM1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Math",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/international-gcse-further-pure-mathematics-2017.html",
    "topics": [
      "Logarithmic and exponential functions",
      "Quadratic functions and binomial expansions",
      "Coordinate geometry and vectors",
      "Calculus: further differentiation and integration",
      "Trigonometry and series"
    ]
  },
  {
    "name": "Mathematics – Unit 1",
    "code": "WMA11",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Math",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/mathematics-2018.html",
    "topics": [
      "Pure Mathematics P1 & P2: Algebra, calculus, trigonometry",
      "Pure Mathematics P3 & P4: Advanced functions, vectors, differential equations",
      "Mechanics M1 & M2: Kinematics, statics, dynamics",
      "Statistics S1 & S2: Probability, distributions, hypothesis testing"
    ]
  },
  {
    "name": "Mathematics",
    "code": "8300",
    "board": "AQA",
    "level": "OL",
    "levelTag": "GCSE",
    "category": "Math",
    "url": "https://www.aqa.org.uk/subjects/mathematics/gcse/mathematics-8300",
    "topics": [
      "Number",
      "Algebra",
      "Ratio, proportion and rates of change",
      "Geometry and measures",
      "Probability",
      "Statistics"
    ]
  },
  {
    "name": "Mathematics",
    "code": "7357",
    "board": "AQA",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Math",
    "url": "https://www.aqa.org.uk/subjects/mathematics/as-and-a-level/mathematics-7357",
    "topics": [
      "Proof and algebra",
      "Functions and coordinate geometry",
      "Sequences, series and trigonometry",
      "Calculus: differentiation and integration",
      "Vectors and numerical methods",
      "Statistics: data, probability, distributions and hypothesis testing",
      "Mechanics: kinematics, forces, Newton laws and moments"
    ]
  },
  {
    "name": "Mathematics",
    "code": "J560",
    "board": "OCR",
    "level": "OL",
    "levelTag": "GCSE",
    "category": "Math",
    "url": "https://www.ocr.org.uk/qualifications/gcse/mathematics-j560-from-2015/",
    "topics": [
      "Number operations and integers",
      "Algebra, functions and graphs",
      "Ratio, proportion and rates of change",
      "Geometry, measures and vectors",
      "Probability and statistics"
    ]
  },
  {
    "name": "Mathematics A",
    "code": "H240",
    "board": "OCR",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Math",
    "url": "https://www.ocr.org.uk/qualifications/as-and-a-level/mathematics-a-h230-h240/",
    "topics": [
      "Pure Mathematics: Proof, algebra, functions, calculus, vectors",
      "Statistics: Sampling, probability, distributions, hypothesis tests",
      "Mechanics: Kinematics, forces, dynamics and projectiles"
    ]
  },
  {
    "name": "Computer Science",
    "code": "0478",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Tech",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-computer-science-0478/",
    "topics": [
      "Data representation (number systems, text, images, sound)",
      "Data transmission and error checking",
      "Hardware (CPU architecture, memory, storage, input/output)",
      "Software (system software, operating systems, translators)",
      "The internet and cyber security",
      "Automated and emerging technologies (AI, robotics, IoT)",
      "Algorithm design and problem-solving (pseudocode, flowcharts)",
      "Programming concepts (variables, arrays, subroutines)",
      "Databases (SQL, primary keys, relational databases)",
      "Boolean logic and truth tables"
    ]
  },
  {
    "name": "Computer Science (9-1)",
    "code": "0984",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Tech",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-computer-science-9-1-0984/",
    "topics": [
      "Data representation and binary arithmetic",
      "Network communication and protocols",
      "Von Neumann architecture and peripherals",
      "System software, security and ethics",
      "Computational thinking and problem solving",
      "High-level programming languages and coding",
      "Relational databases and SQL queries",
      "Logic gates and Boolean circuit design"
    ]
  },
  {
    "name": "Computer Science",
    "code": "9618",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Tech",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-computer-science-9618/",
    "topics": [
      "Information representation, multimedia and compression",
      "Communication and internet technologies (OSI, TCP/IP)",
      "Hardware, processors, virtual machines and logic circuits",
      "Processor fundamentals, assembly language and CPU operations",
      "System software, operating systems and compilers/interpreters",
      "Security, privacy and data integrity",
      "Ethics, ownership and software licences",
      "Database design, normalization (1NF, 2NF, 3NF) and SQL",
      "Algorithm design, sorting and searching algorithms",
      "Data structures (stacks, queues, linked lists, binary trees)",
      "Programming paradigms and object-oriented programming (OOP)",
      "Software engineering and testing methods"
    ]
  },
  {
    "name": "Information & Communication Technology",
    "code": "0417",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Tech",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-information-and-communication-technology-0417/",
    "topics": [
      "Types and components of computer systems",
      "Input and output devices",
      "Storage devices and media",
      "Networks and the effects of using them",
      "The effects of using IT (health, safety, employment)",
      "ICT applications (communication, banking, expert systems)",
      "Systems analysis and design",
      "Practical: Document production and data manipulation",
      "Practical: Web authoring (HTML, CSS) and presentations"
    ]
  },
  {
    "name": "Computer Science",
    "code": "4CP0",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Tech",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/international-gcse-computer-science-2017.html",
    "topics": [
      "Problem solving and algorithms",
      "Programming concepts and practices",
      "Data: representation and structures",
      "Computers: hardware and architecture",
      "Communication and the internet",
      "Emerging trends, security and issues"
    ]
  },
  {
    "name": "Computer Science",
    "code": "8525",
    "board": "AQA",
    "level": "OL",
    "levelTag": "GCSE",
    "category": "Tech",
    "url": "https://www.aqa.org.uk/subjects/computer-science-and-it/gcse/computer-science-8525",
    "topics": [
      "Computational thinking and algorithms",
      "Programming techniques",
      "Data representation",
      "Computer systems and architecture",
      "Computer networks and cyber security",
      "Relational databases and structured query language (SQL)",
      "Ethical, legal and environmental impacts"
    ]
  },
  {
    "name": "Computer Science",
    "code": "7517",
    "board": "AQA",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Tech",
    "url": "https://www.aqa.org.uk/subjects/computer-science-and-it/as-and-a-level/computer-science-7516-7517",
    "topics": [
      "Fundamentals of programming and data structures",
      "Theory of computation and complexity",
      "Fundamentals of data representation and hardware",
      "Computer systems, architecture and networking",
      "Big data and functional programming",
      "Systematic approach to problem solving (project)"
    ]
  },
  {
    "name": "Computer Science",
    "code": "J277",
    "board": "OCR",
    "level": "OL",
    "levelTag": "GCSE",
    "category": "Tech",
    "url": "https://www.ocr.org.uk/qualifications/gcse/computer-science-j277-from-2020/",
    "topics": [
      "Computer systems: Systems architecture, memory and storage",
      "Computer networks, connections and protocols",
      "Network security and system software",
      "Ethical, legal, cultural and environmental impacts",
      "Algorithms and programming fundamentals",
      "Producing robust programs and Boolean logic"
    ]
  },
  {
    "name": "History",
    "code": "0470",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Humanities",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-history-0470/",
    "topics": [
      "The 19th and 20th century international relations",
      "Treaty of Versailles and the League of Nations",
      "Causes and outbreak of World War II",
      "The Cold War (containment, Cuba, Vietnam)",
      "Soviet control in Eastern Europe and collapse of USSR",
      "Depth Study: Germany 1918–45",
      "Depth Study: Russia 1905–41",
      "Depth Study: The USA 1919–41"
    ]
  },
  {
    "name": "History",
    "code": "9489",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Humanities",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-history-9489/",
    "topics": [
      "International Option: Empire, League of Nations & Cold War",
      "European Option: Modern Europe 1789–1917",
      "American Option: Civil War, Gilded Age & New Deal",
      "The Holocaust and historical interpretations"
    ]
  },
  {
    "name": "Geography",
    "code": "0460",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Humanities",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-geography-0460/",
    "topics": [
      "Population dynamics, migration and settlement",
      "Earthquakes, volcanoes, rivers and coasts",
      "Weather, climate and natural vegetation",
      "Development, food production and industry",
      "Tourism, energy and water resources",
      "Environmental risks and sustainability"
    ]
  },
  {
    "name": "Geography",
    "code": "9696",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Humanities",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-geography-9696/",
    "topics": [
      "Hydrology, fluvial geomorphology and atmosphere",
      "Rocks, weathering, population and migration",
      "Settlement dynamics and tropical environments",
      "Coastal, hazardous and arid environments",
      "Global interdependence and economic change"
    ]
  },
  {
    "name": "Psychology",
    "code": "9990",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Humanities",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-psychology-9990/",
    "topics": [
      "Biological psychology and core studies",
      "Cognitive psychology and core studies",
      "Learning approach and conditioning",
      "Social approach and social psychology",
      "Research methods, ethics and design",
      "Clinical psychology and mental health",
      "Organizational psychology and work behaviour"
    ]
  },
  {
    "name": "Psychology",
    "code": "7182",
    "board": "AQA",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Humanities",
    "url": "https://www.aqa.org.uk/subjects/psychology/as-and-a-level/psychology-7181-7182",
    "topics": [
      "Social influence and conformity",
      "Memory: multi-store model, working memory & forgetting",
      "Attachment: stages, caregiver-infant & deprivation",
      "Psychopathology: phobias, depression & OCD",
      "Approaches in psychology and biopsychology",
      "Research methods and statistical testing",
      "Issues and debates in psychology"
    ]
  },
  {
    "name": "Sociology",
    "code": "0495",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Humanities",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-sociology-0495/",
    "topics": [
      "Theory and methods in sociological research",
      "Culture, identity and socialisation",
      "Social inequality and stratification",
      "Family and household structures",
      "Education and achievement",
      "Crime, deviance and social control",
      "Media influences and representations"
    ]
  },
  {
    "name": "Sociology",
    "code": "7192",
    "board": "AQA",
    "level": "IAL",
    "levelTag": "A-level",
    "category": "Humanities",
    "url": "https://www.aqa.org.uk/subjects/sociology/as-and-a-level/sociology-7191-7192",
    "topics": [
      "Education with methods in context",
      "Research methods and sociological methodology",
      "Families and households",
      "The media and representations",
      "Beliefs in society and secularisation",
      "Crime and deviance with theory and methods"
    ]
  },
  {
    "name": "Law",
    "code": "9084",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Humanities",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-law-9084/",
    "topics": [
      "The English legal system and sources of law",
      "Criminal law: elements, offences and defences",
      "Law of contract: formation, terms and remedies",
      "Law of tort: negligence, nuisance and remedies"
    ]
  },
  {
    "name": "Global Perspectives",
    "code": "0457",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Humanities",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-global-perspectives-0457/",
    "topics": [
      "Demographic change, education and employment",
      "Environment, pollution and conservation",
      "Globalisation, trade and digital world",
      "Health, disease and poverty",
      "Law, criminality and human rights"
    ]
  },
  {
    "name": "English – First Language",
    "code": "0500",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Languages",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-english-first-language-0500/",
    "topics": [
      "Comprehension and summary writing",
      "Writer effect and stylistic analysis",
      "Directed writing and argument synthesis",
      "Descriptive and narrative creative composition"
    ]
  },
  {
    "name": "English as a Second Language",
    "code": "0510",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Languages",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-english-as-a-second-language-speaking-endorsement-0510/",
    "topics": [
      "Reading comprehension and multiple matching",
      "Note-making and summary writing",
      "Informal and formal functional writing",
      "Listening comprehension and dialogue tracking"
    ]
  },
  {
    "name": "English Language",
    "code": "9093",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Languages",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-english-language-9093/",
    "topics": [
      "Text analysis and linguistic features",
      "Directed writing and text repurposing",
      "Language change and historical variation",
      "Child language acquisition and development"
    ]
  },
  {
    "name": "English Literature",
    "code": "0475",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Languages",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-literature-in-english-0475/",
    "topics": [
      "Poetry and poetic techniques",
      "Prose: set novels and critical analysis",
      "Drama: classical and contemporary plays",
      "Unseen text commentary"
    ]
  },
  {
    "name": "French",
    "code": "0520",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Languages",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-french-foreign-language-0520/",
    "topics": [
      "Everyday activities and personal life",
      "Personal and social life, health and fitness",
      "The world around us and local community",
      "The world of work and career aspirations",
      "The international world and cultural traditions"
    ]
  },
  {
    "name": "Spanish",
    "code": "0530",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Languages",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-spanish-foreign-language-0530/",
    "topics": [
      "Personal and social identity",
      "Health, food, travel and transport",
      "School life, education and careers",
      "Environment, global issues and modern media"
    ]
  },
  {
    "name": "Arabic",
    "code": "0544",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Languages",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-arabic-first-language-0544/",
    "topics": [
      "Reading comprehension and text analysis",
      "Directed writing and continuous essay writing",
      "Grammar, syntax and vocabulary usage"
    ]
  },
  {
    "name": "Art & Design",
    "code": "0400",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Arts",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-art-and-design-0400/",
    "topics": [
      "Observational recording and visual research",
      "Experimentation with media, materials and techniques",
      "Critical and contextual understanding of artists",
      "Realisation of intentions and personal outcome"
    ]
  },
  {
    "name": "Music",
    "code": "0410",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Arts",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-music-0410/",
    "topics": [
      "Listening: Western classical set works & world music",
      "Performing: Solo and ensemble repertoire",
      "Composing: Two contrasting original compositions"
    ]
  },
  {
    "name": "Drama",
    "code": "0411",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Arts",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-drama-0411/",
    "topics": [
      "Devised theatre and ensemble improvisation",
      "Script interpretation and acting techniques",
      "Staging, lighting and theatre design"
    ]
  },
  {
    "name": "Physical Education",
    "code": "0413",
    "board": "Cambridge",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "PE",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-igcse-physical-education-0413/",
    "topics": [
      "Anatomy and physiology (skeletal & muscular systems)",
      "Health, fitness and training principles",
      "Skill acquisition and psychology in sport",
      "Social, cultural and ethical influences in sport"
    ]
  },
  {
    "name": "Physical Education",
    "code": "9396",
    "board": "Cambridge",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "PE",
    "url": "https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-international-as-and-a-level-physical-education-9396/",
    "topics": [
      "Applied anatomy and physiology",
      "Acquiring, developing and performing movement skills",
      "Contemporary studies in physical education and sport",
      "Exercise and sport physiology",
      "Psychology of sport and performance"
    ]
  },
  {
    "name": "Physical Education",
    "code": "8582",
    "board": "AQA",
    "level": "OL",
    "levelTag": "GCSE",
    "category": "PE",
    "url": "https://www.aqa.org.uk/subjects/physical-education/gcse/physical-education-8582",
    "topics": [
      "Applied anatomy and physiology",
      "Movement analysis and biomechanics",
      "Physical training and fitness testing",
      "Sports psychology, engagement and ethics"
    ]
  },
  {
    "name": "Accounting – Unit 2",
    "code": "WAC12",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/accounting-2015.html",
    "topics": [
      "The Accounting System and Principles",
      "Control Procedures and Trial Balance",
      "Financial Statements of Sole Traders and Partnerships",
      "Financial Statements of Limited Companies",
      "Analysis and Interpretation of Financial Statements",
      "Budgeting and Financial Planning",
      "Cost Accounting and Marginal Costing",
      "Standard Costing and Variance Analysis"
    ]
  },
  {
    "name": "Accounting – Unit 3",
    "code": "WAC13",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/accounting-2015.html",
    "topics": [
      "The Accounting System and Principles",
      "Control Procedures and Trial Balance",
      "Financial Statements of Sole Traders and Partnerships",
      "Financial Statements of Limited Companies",
      "Analysis and Interpretation of Financial Statements",
      "Budgeting and Financial Planning",
      "Cost Accounting and Marginal Costing",
      "Standard Costing and Variance Analysis"
    ]
  },
  {
    "name": "Accounting – Unit 4",
    "code": "WAC14",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/accounting-2015.html",
    "topics": [
      "The Accounting System and Principles",
      "Control Procedures and Trial Balance",
      "Financial Statements of Sole Traders and Partnerships",
      "Financial Statements of Limited Companies",
      "Analysis and Interpretation of Financial Statements",
      "Budgeting and Financial Planning",
      "Cost Accounting and Marginal Costing",
      "Standard Costing and Variance Analysis"
    ]
  },
  {
    "name": "Business – Unit 2",
    "code": "WBS12",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/business-2018.html",
    "topics": [
      "Marketing and people",
      "Managing business activities",
      "Business decisions and strategy",
      "Global business environment"
    ]
  },
  {
    "name": "Business – Unit 3",
    "code": "WBS13",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/business-2018.html",
    "topics": [
      "Marketing and people",
      "Managing business activities",
      "Business decisions and strategy",
      "Global business environment"
    ]
  },
  {
    "name": "Business – Unit 4",
    "code": "WBS14",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/business-2018.html",
    "topics": [
      "Marketing and people",
      "Managing business activities",
      "Business decisions and strategy",
      "Global business environment"
    ]
  },
  {
    "name": "Economics – Unit 2",
    "code": "WEC12",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/economics-2018.html",
    "topics": [
      "Markets in action and market failure",
      "Macroeconomic performance and policy",
      "Business behaviour and labour markets",
      "A global perspective and development"
    ]
  },
  {
    "name": "Economics – Unit 3",
    "code": "WEC13",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/economics-2018.html",
    "topics": [
      "Markets in action and market failure",
      "Macroeconomic performance and policy",
      "Business behaviour and labour markets",
      "A global perspective and development"
    ]
  },
  {
    "name": "Economics – Unit 4",
    "code": "WEC14",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/economics-2018.html",
    "topics": [
      "Markets in action and market failure",
      "Macroeconomic performance and policy",
      "Business behaviour and labour markets",
      "A global perspective and development"
    ]
  },
  {
    "name": "Biology – Unit 2",
    "code": "WBI12",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/biology-2018.html",
    "topics": [
      "Molecules, diet, transport and health",
      "Cells, development, biodiversity and conservation",
      "Energy, environment, microbiology and immunity",
      "Respiration, coordination and gene technology"
    ]
  },
  {
    "name": "Biology – Unit 3",
    "code": "WBI13",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/biology-2018.html",
    "topics": [
      "Molecules, diet, transport and health",
      "Cells, development, biodiversity and conservation",
      "Energy, environment, microbiology and immunity",
      "Respiration, coordination and gene technology"
    ]
  },
  {
    "name": "Biology – Unit 4",
    "code": "WBI14",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/biology-2018.html",
    "topics": [
      "Molecules, diet, transport and health",
      "Cells, development, biodiversity and conservation",
      "Energy, environment, microbiology and immunity",
      "Respiration, coordination and gene technology"
    ]
  },
  {
    "name": "Biology – Unit 5",
    "code": "WBI15",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/biology-2018.html",
    "topics": [
      "Molecules, diet, transport and health",
      "Cells, development, biodiversity and conservation",
      "Energy, environment, microbiology and immunity",
      "Respiration, coordination and gene technology"
    ]
  },
  {
    "name": "Biology – Unit 6",
    "code": "WBI16",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/biology-2018.html",
    "topics": [
      "Molecules, diet, transport and health",
      "Cells, development, biodiversity and conservation",
      "Energy, environment, microbiology and immunity",
      "Respiration, coordination and gene technology"
    ]
  },
  {
    "name": "Chemistry – Unit 2",
    "code": "WCH12",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/chemistry-2018.html",
    "topics": [
      "Structure, bonding and introduction to organic chemistry",
      "Energetics, group chemistry, halogenoalkanes and alcohols",
      "Kinetics, equilibria and organic chemistry",
      "Rates, equilibria and further organic chemistry"
    ]
  },
  {
    "name": "Chemistry – Unit 3",
    "code": "WCH13",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/chemistry-2018.html",
    "topics": [
      "Structure, bonding and introduction to organic chemistry",
      "Energetics, group chemistry, halogenoalkanes and alcohols",
      "Kinetics, equilibria and organic chemistry",
      "Rates, equilibria and further organic chemistry"
    ]
  },
  {
    "name": "Chemistry – Unit 4",
    "code": "WCH14",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/chemistry-2018.html",
    "topics": [
      "Structure, bonding and introduction to organic chemistry",
      "Energetics, group chemistry, halogenoalkanes and alcohols",
      "Kinetics, equilibria and organic chemistry",
      "Rates, equilibria and further organic chemistry"
    ]
  },
  {
    "name": "Chemistry – Unit 5",
    "code": "WCH15",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/chemistry-2018.html",
    "topics": [
      "Structure, bonding and introduction to organic chemistry",
      "Energetics, group chemistry, halogenoalkanes and alcohols",
      "Kinetics, equilibria and organic chemistry",
      "Rates, equilibria and further organic chemistry"
    ]
  },
  {
    "name": "Chemistry – Unit 6",
    "code": "WCH16",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/chemistry-2018.html",
    "topics": [
      "Structure, bonding and introduction to organic chemistry",
      "Energetics, group chemistry, halogenoalkanes and alcohols",
      "Kinetics, equilibria and organic chemistry",
      "Rates, equilibria and further organic chemistry"
    ]
  },
  {
    "name": "Physics – Unit 2",
    "code": "WPH12",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/physics-2018.html",
    "topics": [
      "Mechanics and materials",
      "Waves and electricity",
      "Fields, further mechanics and thermal physics",
      "Nuclear and particle physics, thermodynamics"
    ]
  },
  {
    "name": "Physics – Unit 3",
    "code": "WPH13",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/physics-2018.html",
    "topics": [
      "Mechanics and materials",
      "Waves and electricity",
      "Fields, further mechanics and thermal physics",
      "Nuclear and particle physics, thermodynamics"
    ]
  },
  {
    "name": "Physics – Unit 4",
    "code": "WPH14",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/physics-2018.html",
    "topics": [
      "Mechanics and materials",
      "Waves and electricity",
      "Fields, further mechanics and thermal physics",
      "Nuclear and particle physics, thermodynamics"
    ]
  },
  {
    "name": "Physics – Unit 5",
    "code": "WPH15",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/physics-2018.html",
    "topics": [
      "Mechanics and materials",
      "Waves and electricity",
      "Fields, further mechanics and thermal physics",
      "Nuclear and particle physics, thermodynamics"
    ]
  },
  {
    "name": "Physics – Unit 6",
    "code": "WPH16",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/physics-2018.html",
    "topics": [
      "Mechanics and materials",
      "Waves and electricity",
      "Fields, further mechanics and thermal physics",
      "Nuclear and particle physics, thermodynamics"
    ]
  },
  {
    "name": "Mathematics – Unit 2",
    "code": "WMA12",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Math",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/mathematics-2018.html",
    "topics": [
      "Pure Mathematics P1 & P2: Algebra, calculus, trigonometry",
      "Pure Mathematics P3 & P4: Advanced functions, vectors, differential equations",
      "Mechanics M1 & M2: Kinematics, statics, dynamics",
      "Statistics S1 & S2: Probability, distributions, hypothesis testing"
    ]
  },
  {
    "name": "Mathematics – Unit 3",
    "code": "WMA13",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Math",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/mathematics-2018.html",
    "topics": [
      "Pure Mathematics P1 & P2: Algebra, calculus, trigonometry",
      "Pure Mathematics P3 & P4: Advanced functions, vectors, differential equations",
      "Mechanics M1 & M2: Kinematics, statics, dynamics",
      "Statistics S1 & S2: Probability, distributions, hypothesis testing"
    ]
  },
  {
    "name": "Mathematics – Unit 4",
    "code": "WMA14",
    "board": "Edexcel",
    "level": "IAL",
    "levelTag": "IAL",
    "category": "Math",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-advanced-levels/mathematics-2018.html",
    "topics": [
      "Pure Mathematics P1 & P2: Algebra, calculus, trigonometry",
      "Pure Mathematics P3 & P4: Advanced functions, vectors, differential equations",
      "Mechanics M1 & M2: Kinematics, statics, dynamics",
      "Statistics S1 & S2: Probability, distributions, hypothesis testing"
    ]
  },
  {
    "name": "Accounting (Modular)",
    "code": "4XAC1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/accounting-2023-modular.html",
    "topics": [
      "The accounting framework",
      "Books of original entry and ledger accounts",
      "Verification of accounting records",
      "Financial statements of sole traders",
      "Financial statements of partnerships and manufacturers",
      "Accounting ratios and interpretation"
    ]
  },
  {
    "name": "Biology (Modular)",
    "code": "4XBI1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/biology-2024-modular.html",
    "topics": [
      "The nature and variety of living organisms",
      "Structures and functions in living organisms",
      "Reproduction and inheritance",
      "Ecology and the environment",
      "Use of biological resources"
    ]
  },
  {
    "name": "Chemistry (Modular)",
    "code": "4XCH1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/chemistry-2024-modular.html",
    "topics": [
      "Principles of chemistry",
      "Inorganic chemistry",
      "Physical chemistry",
      "Organic chemistry"
    ]
  },
  {
    "name": "Commerce (Modular)",
    "code": "4XCM1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/commerce-2023-modular.html",
    "topics": [
      "The commercial environment and business activity",
      "Finance for commerce",
      "Marketing and the consumer",
      "Production, operations and business planning",
      "Communication and business documents"
    ]
  },
  {
    "name": "Economics (Modular)",
    "code": "4XEC1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Business",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/economics-2023-modular.html",
    "topics": [
      "Market systems and resource allocation",
      "Business economics and production",
      "Government and the economy",
      "The global economy and trade"
    ]
  },
  {
    "name": "English Language A (Modular)",
    "code": "4XEA1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Languages",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/english-language-a-2023-modular.html",
    "topics": [
      "Reading comprehension and analysis",
      "Summary writing and comparison of texts",
      "Directed writing and creative composition",
      "Spoken language endorsement"
    ]
  },
  {
    "name": "English Literature (Modular)",
    "code": "4XET1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Languages",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/english-literature-2023-modular.html",
    "topics": [
      "Modern prose and drama",
      "Literary heritage prose and drama",
      "Poetry anthology and unseen poetry",
      "Critical analysis and comparison"
    ]
  },
  {
    "name": "English as a Second Language (Modular)",
    "code": "4XES2",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Languages",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/english-as-a-second-language-2023.html",
    "topics": [
      "Reading comprehension and multiple matching",
      "Note-making and summary writing",
      "Informal, semi-formal and formal writing",
      "Listening comprehension and spoken interaction"
    ]
  },
  {
    "name": "Geography (Modular)",
    "code": "4XGE1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Humanities",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/geography-2023-modular.html",
    "topics": [
      "Physical geography: landscapes and processes",
      "Human geography: population, settlement and development",
      "Urbanisation and global issues",
      "Geographical skills and fieldwork"
    ]
  },
  {
    "name": "History (Modular)",
    "code": "4XHI1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Humanities",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/history-2023-modular.html",
    "topics": [
      "The 19th and 20th century international relations",
      "The Cold War and its aftermath",
      "Russia and the Soviet Union",
      "Historical source analysis and essay skills"
    ]
  },
  {
    "name": "Mathematics A (Modular) – Foundation Tier",
    "code": "4XMAF",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Math",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/mathematics-a-2024-modular.html",
    "topics": [
      "Number and algebra",
      "Geometry and trigonometry",
      "Statistics and probability",
      "Mathematical reasoning and problem solving"
    ]
  },
  {
    "name": "Mathematics A (Modular) – Higher Tier",
    "code": "4XMAH",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Math",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/mathematics-a-2024-modular.html",
    "topics": [
      "Number and algebra",
      "Geometry and trigonometry",
      "Statistics and probability",
      "Mathematical reasoning and problem solving"
    ]
  },
  {
    "name": "Physics (Modular)",
    "code": "4XPH1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/physics-2024-modular.html",
    "topics": [
      "Forces and motion",
      "Electricity",
      "Waves",
      "Energy resources and energy transfers",
      "Solids, liquids and gases",
      "Magnetism and electromagnetism",
      "Radioactivity and particles",
      "Astrophysics"
    ]
  },
  {
    "name": "Religious Studies (Modular)",
    "code": "4XRS1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Humanities",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/religious-studies-2023-modular.html",
    "topics": [
      "Beliefs and values",
      "Living the religious life",
      "Sources of religious wisdom and authority",
      "Religion, peace and conflict",
      "Ethics and relationships"
    ]
  },
  {
    "name": "Science (Double Award) (Modular)",
    "code": "4XSD1",
    "board": "Edexcel",
    "level": "OL",
    "levelTag": "IGCSE",
    "category": "Sciences",
    "url": "https://qualifications.pearson.com/en/qualifications/edexcel-international-gcses/science-double-award-2024-modular.html",
    "topics": [
      "Biology: organisms and life processes",
      "Chemistry: principles, materials and reactions",
      "Physics: forces, energy and waves",
      "Practical skills and scientific enquiry"
    ]
  }
]

export const LEVEL_TAGS: (LevelTag | 'All')[] = ['All', 'IGCSE', 'GCSE', 'IAL', 'A-level', 'O Level']
export const FILTER_BOARDS: (Board | 'All')[] = ['All', 'Cambridge', 'Edexcel', 'AQA', 'OCR']

export interface SeedFilter {
  query: string
  board: Board | 'All'
  level: LevelTag | Level | 'All'
  category?: SubjectCategory | 'All'
}

/** Boards that actually appear in the catalogue. */
export const CATALOGUE_BOARDS: Board[] = BOARDS.filter((b) => b !== 'Other')

/** Levels offered by a board, in the catalogue's display order. */
export const levelsForBoard = (board: Board): LevelTag[] => {
  const available = new Set(SYLLABUS_SEEDS.filter((s) => s.board === board).map((s) => s.levelTag))
  return LEVEL_TAGS.filter((l): l is LevelTag => l !== 'All' && available.has(l))
}

/** Catalogue subjects for a board + level, sorted by name then code. */
export const subjectsFor = (board: Board, level: LevelTag | 'All'): SyllabusSeed[] =>
  SYLLABUS_SEEDS.filter(
    (s) => s.board === board && (level === 'All' || s.levelTag === level),
  ).sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code))

/** Search + filter across the catalogue for the subjects management page. */
export const filterSeeds = (seeds: SyllabusSeed[], f: SeedFilter): SyllabusSeed[] => {
  const query = f.query.trim().toLowerCase()
  return seeds.filter((s) => {
    if (f.board !== 'All' && s.board !== f.board) return false
    if (f.level !== 'All' && s.levelTag !== f.level && s.level !== f.level) return false
    if (f.category && f.category !== 'All' && s.category !== f.category) return false
    if (!query) return true
    return (
      s.name.toLowerCase().includes(query) ||
      s.code.toLowerCase().includes(query) ||
      s.board.toLowerCase().includes(query) ||
      s.levelTag.toLowerCase().includes(query) ||
      s.topics.some((t) => t.toLowerCase().includes(query))
    )
  })
}
