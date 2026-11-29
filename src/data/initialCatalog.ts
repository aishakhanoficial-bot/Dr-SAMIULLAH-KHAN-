export interface SeedMedicineInput {
  id: string;
  name: string;
  genericName: string;
  category: string;
  description: string;
  dosage: string;
  manufacturer: string;
  packSize: string;
  warnings: string;
  pricePkr: number;
  stock: number;
  available: boolean;
  prescriptionRequired: boolean;
  imageUrl: string;
  slotOrder: number;
}

export const INITIAL_STORE_SETTINGS = {
  storeName: 'Dr. Samiullah Khan',
  contactNumber: '0312 686 5001',
  logoUrl: '',
  logoStoragePath: '',
  currency: 'PKR' as const,
  deliveryCharges: 150,
  freeDeliveryThreshold: 2500,
  cancellationPolicy:
    'Orders can be cancelled directly by the customer before dispatch (New Order, Confirmed, or Processing status). Once shipped, please call 0312 686 5001 for urgent pharmacy assistance.',
  storeAvailable: true,
  soundNotificationsEnabled: true,
  pushNotificationsEnabled: true,
  whatsappNotificationsEnabled: false,
  whatsappDestinationNumber: '0312 686 5001',
};

export const INITIAL_10_MEDICINES: SeedMedicineInput[] = [
  {
    id: 'med_01_medigel_500',
    name: 'Medigel Analgesic 500mg',
    genericName: 'Ibuprofen / Paracetamol Complex',
    category: 'Pain Relief',
    description:
      'Rapid-action film-coated tablets formulated for fever reduction, headache, joint discomfort, and post-procedure pain management.',
    dosage: '1 tablet every 6 to 8 hours after meals. Do not exceed 4 tablets in 24 hours.',
    manufacturer: 'Samiullah Clinical Formulations',
    packSize: '20 Film-Coated Tablets',
    warnings: 'Take with food. Avoid if allergic to NSAIDs or with active gastric ulcers.',
    pricePkr: 320,
    stock: 85,
    available: true,
    prescriptionRequired: false,
    imageUrl: '/src/assets/images/med_pain_relief_1795959869521.jpg',
    slotOrder: 1,
  },
  {
    id: 'med_02_amoxicillin_500',
    name: 'Amoxicillin 500mg Capsules',
    genericName: 'Amoxicillin Trihydrate BP',
    category: 'Antibiotics',
    description:
      'Broad-spectrum penicillin antibiotic indicated for bacterial respiratory, ear, throat, and urinary tract infections under physician supervision.',
    dosage: '1 capsule every 8 hours for the full prescribed course (typically 5–7 days).',
    manufacturer: 'Medipharma GMP Labs',
    packSize: '30 Capsules (3x10 Blister)',
    warnings: 'Prescription required. Complete the full antibiotic course even if symptoms improve.',
    pricePkr: 680,
    stock: 48,
    available: true,
    prescriptionRequired: true,
    imageUrl: '/src/assets/images/med_antibiotic_capsules_1795959869618.jpg',
    slotOrder: 2,
  },
  {
    id: 'med_03_cough_syrup',
    name: 'Clinical Cough & Congestion Syrup',
    genericName: 'Dextromethorphan + Guaifenesin + Menthol',
    category: 'Respiratory',
    description:
      'Soothing amber glass pharmacy formula engineered to calm persistent dry coughs, loosen chest congestion, and ease throat irritation.',
    dosage: 'Adults: 10ml every 6 hours using the graduated dosing cup. Shake well before use.',
    manufacturer: 'Dr. Samiullah Dispensary',
    packSize: '120ml Glass Bottle + Cup',
    warnings: 'May cause mild drowsiness. Consult a doctor before giving to children under 6.',
    pricePkr: 450,
    stock: 60,
    available: true,
    prescriptionRequired: false,
    imageUrl: '/src/assets/images/med_cough_syrup_1795959870169.jpg',
    slotOrder: 3,
  },
  {
    id: 'med_04_vitamin_d3_calcium',
    name: 'Vitamin D3 + Calcium Synergy',
    genericName: 'Cholecalciferol 5000 IU + Calcium Citrate 1000mg',
    category: 'Vitamins & Supplements',
    description:
      'High-absorption bone density, neuromuscular function, and immune support formula designed for daily clinical supplementation.',
    dosage: '1 capsule daily with a main meal or as directed by your physician.',
    manufacturer: 'NutraClinical Pakistan',
    packSize: '60 Capsules',
    warnings: 'Do not exceed recommended daily dose without serum Vitamin D testing.',
    pricePkr: 1450,
    stock: 40,
    available: true,
    prescriptionRequired: false,
    imageUrl: '/src/assets/images/med_vitamin_d3_1795959871262.jpg',
    slotOrder: 4,
  },
  {
    id: 'med_05_cardio_ten_10',
    name: 'Cardio-Ten 10mg Tablets',
    genericName: 'Amlodipine + Lisinopril 10mg',
    category: 'Cardiovascular',
    description:
      'Dual-action antihypertensive combination therapy supporting consistent blood pressure regulation and long-term vascular protection.',
    dosage: '1 tablet once daily at the same time each morning or as prescribed.',
    manufacturer: 'CardioCare Pharmaceuticals',
    packSize: '30 Tablets (3x10)',
    warnings: 'Prescription required. Monitor blood pressure regularly; do not discontinue abruptly.',
    pricePkr: 890,
    stock: 52,
    available: true,
    prescriptionRequired: true,
    imageUrl: '/src/assets/images/med_blood_pressure_1795959870324.jpg',
    slotOrder: 5,
  },
  {
    id: 'med_06_omeprazole_20',
    name: 'Omeprazole 20mg Gastro Capsules',
    genericName: 'Omeprazole Enteric-Coated Pellets',
    category: 'Digestive Care',
    description:
      'Delayed-release proton pump inhibitor providing 24-hour relief from acid reflux, GERD, heartburn, and gastric hyperacidity.',
    dosage: '1 capsule once daily 30 minutes before breakfast.',
    manufacturer: 'Helix Pharma',
    packSize: '14 Capsules',
    warnings: 'Swallow whole; do not crush or chew enteric-coated capsules.',
    pricePkr: 290,
    stock: 95,
    available: true,
    prescriptionRequired: false,
    imageUrl: '',
    slotOrder: 6,
  },
  {
    id: 'med_07_cetirizine_10',
    name: 'Cetirizine 10mg Allergy Relief',
    genericName: 'Cetirizine Dihydrochloride',
    category: 'Allergy & ENT',
    description:
      'Second-generation non-drowsy antihistamine for seasonal allergic rhinitis, sneezing, watery eyes, and skin urticaria.',
    dosage: '1 tablet once daily, preferably in the evening.',
    manufacturer: 'Medipharma GMP Labs',
    packSize: '20 Tablets',
    warnings: 'Consult physician during pregnancy or severe renal impairment.',
    pricePkr: 180,
    stock: 120,
    available: true,
    prescriptionRequired: false,
    imageUrl: '',
    slotOrder: 7,
  },
  {
    id: 'med_08_metformin_500',
    name: 'Metformin HCl 500mg ER',
    genericName: 'Metformin Hydrochloride Extended Release',
    category: 'Diabetes Care',
    description:
      'First-line extended-release glycemic control therapy supporting steady blood glucose levels for Type 2 diabetes management.',
    dosage: '1 tablet with evening meal or as prescribed by your endocrinologist.',
    manufacturer: 'EndoLife Labs',
    packSize: '30 Tablets',
    warnings: 'Prescription required. Stay hydrated and attend routine kidney function checks.',
    pricePkr: 360,
    stock: 70,
    available: true,
    prescriptionRequired: true,
    imageUrl: '',
    slotOrder: 8,
  },
  {
    id: 'med_09_azithromycin_500',
    name: 'Azithromycin 500mg 3-Day Pack',
    genericName: 'Azithromycin Dihydrate USP',
    category: 'Antibiotics',
    description:
      'Targeted macrolide antibiotic course for acute bacterial bronchitis, sinusitis, and community-acquired respiratory infections.',
    dosage: '1 tablet once daily for 3 consecutive days or as prescribed.',
    manufacturer: 'Medipharma GMP Labs',
    packSize: '3 Film-Coated Tablets',
    warnings: 'Prescription required. Inform your doctor of any cardiac rhythm conditions.',
    pricePkr: 540,
    stock: 44,
    available: true,
    prescriptionRequired: true,
    imageUrl: '',
    slotOrder: 9,
  },
  {
    id: 'med_10_ors_electrolytes',
    name: 'Clinical ORS Hydration Sachets',
    genericName: 'WHO Low-Osmolarity Oral Rehydration Salts',
    category: 'Hydration & First Aid',
    description:
      'WHO-standardized sodium, potassium, and glucose electrolyte blend for rapid recovery from dehydration, heat exhaustion, and fluid loss.',
    dosage: 'Dissolve 1 sachet completely in 1 liter of clean drinking water. Consume within 24 hours.',
    manufacturer: 'Dr. Samiullah Dispensary',
    packSize: '10 Sachets Box',
    warnings: 'Use only clean boiled or filtered water; do not boil solution after mixing.',
    pricePkr: 240,
    stock: 140,
    available: true,
    prescriptionRequired: false,
    imageUrl: '',
    slotOrder: 10,
  },
];
