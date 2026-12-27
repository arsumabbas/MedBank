# QBank Conversion Validation Report

- **Status**: **FAIL**
- **Schema Version**: v2
- **Generated At**: 2026-12-16T12:09:19.407Z
- **QBank Slug**: `bad-test-qbank`
- **QBank Name**: Malformed Test Bank
- **Step**: Step 1
- **Version**: 1.0.0
- **Questions Checked**: 2
- **Option Count Range**: 1–5 options
- **Blocking Errors**: 11
- **Warnings**: 0
- **Embedded Media Assets**: 0
- **Peer Percentage Policy**: nullable (null when unavailable; preserves explicit 0-100 percentages without inventing values)

## Blocking Errors (11)

1. **[AMBIGUOUS_WORD_TABLE]** (ID=BAD-1001, Field=table): BAD-1001: found a Word table (Col1 | Col2) inside section "vignette". Place lab tables under "Lab Findings:" (3 columns) or comparison tables under "Comparison Table:" / "Explanation:".
2. **[INVALID_SUBJECT]** (ID=BAD-1001, Row=2, Field=subject): BAD-1001: invalid subject "Cardiology". Allowed: Anatomy, Behavioral Science, Biochemistry, Embryology, Genetics, Immunology, Microbiology, Pathology, Pharmacology, Physiology.
3. **[INVALID_SYSTEM]** (ID=BAD-1001, Row=2, Field=system): BAD-1001: invalid system "Heart". Allowed: General Principles, Behavioral Health, Blood & Lymphoreticular, Cardiovascular System, Endocrine System, Gastrointestinal System, Immune System, Multisystem Processes, Musculoskeletal System, Nervous System & Special Senses, Renal & Urinary System, Reproductive System, Respiratory System, Skin & Subcutaneous Tissue.
4. **[INVALID_DIFFICULTY]** (ID=BAD-1001, Row=2, Field=difficulty): BAD-1001: invalid difficulty "Extreme". Allowed: Easy, Medium, Hard.
5. **[MISSING_OPTION]** (ID=BAD-1001, Row=2, Field=options): BAD-1001: at least 2 non-empty answer options are required (found 1).
6. **[INVALID_CORRECT_ANSWER]** (ID=BAD-1001, Row=2, Field=correct_answer): BAD-1001: invalid "correct_answer" ("Z"). Must match one of the question's option IDs (A).
7. **[INVALID_INCORRECT_OPTION_KEY]** (ID=BAD-1001, Row=2, Field=incorrect_options_explanation): BAD-1001: unexpected option key "B" in incorrect explanations.
8. **[MISSING_IMAGE_ASSET]** (ID=BAD-1001, Row=2, Field=image_filename): BAD-1001: referenced media file "missing_file_not_found.png" was not found in "/app/applet/scripts/qbank-converter/test-output/malformed-run/malformed-sample-media".
9. **[DUPLICATE_QUESTION_ID]** (ID=BAD-1001, Row=3, Field=question_id): Duplicate question ID "BAD-1001" (first seen at row 2, duplicated at row 3).
10. **[INCORRECT_RATIONALE_FOR_CORRECT_OPTION]** (ID=BAD-1001, Row=3, Field=incorrect_options_explanation): BAD-1001: contains an incorrect-option rationale for "A", which is marked as the correct answer.
11. **[MISSING_INCORRECT_RATIONALE]** (ID=BAD-1001, Row=3, Field=incorrect_options_explanation): BAD-1001: missing incorrect-option explanation for option "E".
