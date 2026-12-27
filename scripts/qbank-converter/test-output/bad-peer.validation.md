# QBank Conversion Validation Report

- **Status**: **FAIL**
- **Schema Version**: v2
- **Generated At**: 2026-12-16T12:09:27.990Z
- **QBank Slug**: `bad-peer`
- **QBank Name**: Bad Peer
- **Step**: Step 1
- **Version**: 1.0.0
- **Questions Checked**: 1
- **Option Count Range**: 2–2 options
- **Blocking Errors**: 3
- **Warnings**: 0
- **Embedded Media Assets**: 0
- **Peer Percentage Policy**: nullable (null when unavailable; preserves explicit 0-100 percentages without inventing values)

## Blocking Errors (3)

1. **[MISSING_META_COLUMN]** (Field=description): Worksheet "QBank_Meta" is missing column "description".
2. **[INVALID_PEER_PERCENTAGE]** (ID=BAD-PEER-1, Row=2, Field=options): BAD-PEER-1: option "A" has invalid peerPercentage (120). Expected null or a number between 0 and 100.
3. **[INVALID_PEER_PERCENTAGE]** (ID=BAD-PEER-1, Row=2, Field=options): BAD-PEER-1: option "B" has invalid peerPercentage (-5). Expected null or a number between 0 and 100.
