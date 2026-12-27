/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { LabCategory } from '../types';

export const LAB_VALUES_DATA: LabCategory[] = [
  {
    name: 'Serum Electrolytes & Renal',
    items: [
      { test: 'Sodium (Na+)', conventional: '136–145 mEq/L', si: '136–145 mmol/L' },
      { test: 'Potassium (K+)', conventional: '3.5–5.0 mEq/L', si: '3.5–5.0 mmol/L' },
      { test: 'Chloride (Cl-)', conventional: '95–105 mEq/L', si: '95–105 mmol/L' },
      { test: 'Bicarbonate (HCO3-)', conventional: '22–28 mEq/L', si: '22–28 mmol/L' },
      { test: 'Blood Urea Nitrogen (BUN)', conventional: '7–20 mg/dL', si: '2.5–7.1 mmol/L' },
      { test: 'Serum Creatinine', conventional: '0.6–1.2 mg/dL', si: '53–106 µmol/L' },
      { test: 'Serum Glucose (Fasting)', conventional: '70–99 mg/dL', si: '3.9–5.5 mmol/L' },
      { test: 'Calcium (Total)', conventional: '8.4–10.2 mg/dL', si: '2.1–2.6 mmol/L' },
      { test: 'Magnesium', conventional: '1.5–2.0 mg/dL', si: '0.75–1.0 mmol/L' },
      { test: 'Phosphate (Inorganic)', conventional: '3.0–4.5 mg/dL', si: '1.0–1.5 mmol/L' },
      { test: 'Anion Gap', conventional: '8–12 mEq/L', si: '8–12 mmol/L' },
    ],
  },
  {
    name: 'Hematology & Coagulation',
    items: [
      { test: 'Hemoglobin (Male)', conventional: '13.5–17.5 g/dL', si: '135–175 g/L' },
      { test: 'Hemoglobin (Female)', conventional: '12.0–16.0 g/dL', si: '120–160 g/L' },
      { test: 'Hematocrit (Male)', conventional: '41–50%', si: '0.41–0.50' },
      { test: 'Hematocrit (Female)', conventional: '36–46%', si: '0.36–0.46' },
      { test: 'Mean Corpuscular Volume (MCV)', conventional: '80–100 µm³', si: '80–100 fL' },
      { test: 'Platelet Count', conventional: '150,000–450,000/mm³', si: '150–450 × 10⁹/L' },
      { test: 'White Blood Cell (WBC)', conventional: '4,500–11,000/mm³', si: '4.5–11.0 × 10⁹/L' },
      { test: 'Neutrophils', conventional: '54–62%', si: '0.54–0.62' },
      { test: 'Lymphocytes', conventional: '25–33%', si: '0.25–0.33' },
      { test: 'Monocytes', conventional: '3–7%', si: '0.03–0.07' },
      { test: 'Eosinophils', conventional: '1–3%', si: '0.01–0.03' },
      { test: 'Prothrombin Time (PT)', conventional: '11–13.5 seconds', si: '11–13.5 s' },
      { test: 'INR (Normal)', conventional: '0.8–1.1', si: '0.8–1.1' },
      { test: 'Activated PTT (aPTT)', conventional: '25–35 seconds', si: '25–35 s' },
      { test: 'Ferritin (Male)', conventional: '20–250 ng/mL', si: '20–250 µg/L' },
      { test: 'Ferritin (Female)', conventional: '10–120 ng/mL', si: '10–120 µg/L' },
      { test: 'Transferrin Saturation', conventional: '20–50%', si: '0.20–0.50' },
    ],
  },
  {
    name: 'Hepatic & Cardiac Enzymes',
    items: [
      { test: 'ALT (Alanine Aminotransferase)', conventional: '7–56 U/L', si: '7–56 U/L' },
      { test: 'AST (Aspartate Aminotransferase)', conventional: '10–40 U/L', si: '10–40 U/L' },
      { test: 'Alkaline Phosphatase (ALP)', conventional: '44–147 U/L', si: '44–147 U/L' },
      { test: 'Bilirubin (Total)', conventional: '0.2–1.2 mg/dL', si: '3.4–20.5 µmol/L' },
      { test: 'Bilirubin (Direct)', conventional: '0.0–0.3 mg/dL', si: '0.0–5.1 µmol/L' },
      { test: 'Albumin', conventional: '3.5–5.5 g/dL', si: '35–55 g/L' },
      { test: 'Total Protein', conventional: '6.0–8.3 g/dL', si: '60–83 g/L' },
      { test: 'Troponin I (High Sensitivity)', conventional: '< 0.04 ng/mL', si: '< 0.04 µg/L' },
      { test: 'Troponin T', conventional: '< 0.01 ng/mL', si: '< 0.01 µg/L' },
      { test: 'CK-MB', conventional: '< 3.0 ng/mL', si: '< 3.0 µg/L' },
      { test: 'BNP (B-type Natriuretic Peptide)', conventional: '< 100 pg/mL', si: '< 29 pmol/L' },
      { test: 'Lipase', conventional: '0–160 U/L', si: '0–160 U/L' },
      { test: 'Amylase', conventional: '28–100 U/L', si: '28–100 U/L' },
    ],
  },
  {
    name: 'Arterial Blood Gases (Room Air)',
    items: [
      { test: 'pH', conventional: '7.35–7.45', si: '7.35–7.45' },
      { test: 'pCO2', conventional: '35–45 mm Hg', si: '4.7–6.0 kPa' },
      { test: 'pO2', conventional: '80–100 mm Hg', si: '10.6–13.3 kPa' },
      { test: 'HCO3-', conventional: '22–28 mEq/L', si: '22–28 mmol/L' },
      { test: 'O2 Saturation (SaO2)', conventional: '95–99%', si: '0.95–0.99' },
      { test: 'Base Excess', conventional: '-2 to +2 mEq/L', si: '-2 to +2 mmol/L' },
    ],
  },
  {
    name: 'Endocrine & Metabolic',
    items: [
      { test: 'Thyroid-Stimulating Hormone (TSH)', conventional: '0.4–4.0 µU/mL', si: '0.4–4.0 mU/L' },
      { test: 'Free Thyroxine (FT4)', conventional: '0.8–1.8 ng/dL', si: '10–23 pmol/L' },
      { test: 'Hemoglobin A1c', conventional: '< 5.7% (Normal)', si: '< 39 mmol/mol' },
      { test: 'Cortisol (8 AM)', conventional: '5–23 µg/dL', si: '138–635 nmol/L' },
      { test: 'Parathyroid Hormone (PTH)', conventional: '10–65 pg/mL', si: '10–65 ng/L' },
      { test: 'Total Cholesterol', conventional: '< 200 mg/dL', si: '< 5.2 mmol/L' },
      { test: 'Triglycerides', conventional: '< 150 mg/dL', si: '< 1.7 mmol/L' },
      { test: 'HDL Cholesterol (Male)', conventional: '> 40 mg/dL', si: '> 1.0 mmol/L' },
      { test: 'HDL Cholesterol (Female)', conventional: '> 50 mg/dL', si: '> 1.3 mmol/L' },
      { test: 'LDL Cholesterol', conventional: '< 100 mg/dL', si: '< 2.6 mmol/L' },
      { test: 'Uric Acid (Male)', conventional: '3.4–7.0 mg/dL', si: '200–420 µmol/L' },
    ],
  },
  {
    name: 'Cerebrospinal Fluid (CSF)',
    items: [
      { test: 'Opening Pressure', conventional: '70–180 mm H2O', si: '70–180 mm H2O' },
      { test: 'CSF Protein', conventional: '15–45 mg/dL', si: '0.15–0.45 g/L' },
      { test: 'CSF Glucose', conventional: '40–70 mg/dL (>60% serum)', si: '2.2–3.9 mmol/L' },
      { test: 'WBC Count (Adults)', conventional: '0–5 /mm³ (mononuclear)', si: '0–5 × 10⁶/L' },
      { test: 'RBC Count', conventional: '0 /mm³', si: '0 /mm³' },
    ],
  },
];
