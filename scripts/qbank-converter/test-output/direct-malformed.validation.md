# QBank Conversion Validation Report

- **Status**: **FAIL**
- **Schema Version**: v2
- **Generated At**: 2026-12-16T12:09:23.000Z
- **QBank Slug**: `bad-xlsx`
- **QBank Name**: Bad XLSX
- **Step**: Step 1
- **Version**: 1.0.0
- **Questions Checked**: 1
- **Option Count Range**: 5–5 options
- **Blocking Errors**: 6
- **Warnings**: 0
- **Embedded Media Assets**: 0
- **Peer Percentage Policy**: nullable (null when unavailable; preserves explicit 0-100 percentages without inventing values)

## Blocking Errors (6)

1. **[MISSING_META_COLUMN]** (Field=step): Worksheet "QBank_Meta" is missing column "step".
2. **[MISSING_META_COLUMN]** (Field=version): Worksheet "QBank_Meta" is missing column "version".
3. **[MISSING_META_COLUMN]** (Field=description): Worksheet "QBank_Meta" is missing column "description".
4. **[INVALID_CORRECT_ANSWER]** (ID=BAD-X1, Row=2, Field=correct_answer): BAD-X1: invalid "correct_answer" ("Z"). Must match one of the question's option IDs (A, B, C, D, E).
5. **[MISSING_EXPLANATION]** (ID=BAD-X1, Row=2, Field=detailed_explanation): BAD-X1: missing required "detailed_explanation".
6. **[INVALID_REFERENCE]** (ID=BAD-X1, Row=2, Field=references): BAD-X1: Unsafe protocol in reference "javascript:alert(1)".
