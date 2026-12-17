import { validateModerationReferenceData } from './moderation-reference-data.js';

export async function seedModerationReferenceData(client) {
  const rows = validateModerationReferenceData();

  for (const row of rows) {
    await client.query(
      `
        UPDATE "ModerationTerm"
        SET
          term = $2,
          source = 'REFERENCE'::"ModerationTermSource",
          "referenceKey" = $1,
          "isActive" = $7,
          "updatedAt" = NOW()
        WHERE source = 'REFERENCE'::"ModerationTermSource"
          AND "normalizedTerm" = $3
          AND category = $4::"ModerationTermCategory"
          AND "matchMode" = $5::"ModerationMatchMode"
          AND surface = $6::"ModerationSurface"
      `,
      [
        row.referenceKey,
        row.term,
        row.normalizedTerm,
        row.category,
        row.matchMode,
        row.surface,
        row.isActive,
      ],
    );

    await client.query(
      `
        INSERT INTO "ModerationTerm" (
          id,
          term,
          "normalizedTerm",
          category,
          "matchMode",
          surface,
          source,
          "referenceKey",
          "isActive",
          "createdAt",
          "updatedAt"
        )
        SELECT
          gen_random_uuid()::text,
          $2::text,
          $3::text,
          $4::"ModerationTermCategory",
          $5::"ModerationMatchMode",
          $6::"ModerationSurface",
          'REFERENCE'::"ModerationTermSource",
          $1::text,
          $7::boolean,
          NOW(),
          NOW()
        -- 운영자 term(OPERATIONS)이 같은 항목을 가지면 그 행은 운영자 소유로 두고 이 manifest 항목을 넣지 않는다.
        WHERE NOT EXISTS (
          SELECT 1
          FROM "ModerationTerm"
          WHERE source = 'OPERATIONS'::"ModerationTermSource"
            AND "normalizedTerm" = $3::text
            AND category = $4::"ModerationTermCategory"
            AND "matchMode" = $5::"ModerationMatchMode"
            AND surface = $6::"ModerationSurface"
        )
        ON CONFLICT ("referenceKey")
        DO UPDATE SET
          term = EXCLUDED.term,
          "normalizedTerm" = EXCLUDED."normalizedTerm",
          category = EXCLUDED.category,
          "matchMode" = EXCLUDED."matchMode",
          surface = EXCLUDED.surface,
          source = 'REFERENCE'::"ModerationTermSource",
          "isActive" = EXCLUDED."isActive",
          "updatedAt" = NOW()
      `,
      [
        row.referenceKey,
        row.term,
        row.normalizedTerm,
        row.category,
        row.matchMode,
        row.surface,
        row.isActive,
      ],
    );
  }

  const referenceKeys = rows.map((row) => row.referenceKey);
  const deactivated = await client.query(
    `
      UPDATE "ModerationTerm"
      SET
        "isActive" = FALSE,
        "updatedAt" = NOW()
      WHERE source = 'REFERENCE'::"ModerationTermSource"
        AND NOT ("referenceKey" = ANY($1::text[]))
        AND "isActive" = TRUE
    `,
    [referenceKeys],
  );

  return {
    moderationTerms: rows.length,
    deactivatedModerationTerms: deactivated.rowCount ?? 0,
  };
}
