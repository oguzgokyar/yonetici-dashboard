'use client';

import {
  BRIEF_FIELDS,
  DOCUMENT_FIELDS,
  type BrandBriefState,
} from '@/lib/strategy-brand-brief';

export function BrandBriefEditor({
  value,
  onChange,
  disabled = false,
}: {
  value: BrandBriefState;
  onChange: (value: BrandBriefState) => void;
  disabled?: boolean;
}) {
  return (
    <div className="strategy-brand-editor">
      <details open>
        <summary>Marka Temeli</summary>
        <p className="strategy-brand-help">
          Ürün / Hizmet, Hedef Kitle ve Problem / Dönüşüm alanları belge hazırlama ve onay için zorunludur.
        </p>
        <div className="strategy-brand-fields">
          {BRIEF_FIELDS.map(([key, label]) => (
            <label key={key} className="strategy-field" htmlFor={`brand-brief-${key}`}>
              <span className="strategy-field-label">{label}</span>
              <textarea
                id={`brand-brief-${key}`}
                className="strategy-textarea"
                rows={3}
                value={value.brief[key]}
                maxLength={2000}
                disabled={disabled}
                onChange={(event) =>
                  onChange({
                    ...value,
                    brief: {
                      ...value.brief,
                      [key]: event.target.value,
                    },
                  })
                }
              />
            </label>
          ))}
        </div>
      </details>

      <details open>
        <summary>Marka Değer Vaadi &amp; Niş Özeti</summary>
        <p className="strategy-brand-help">
          Mevcut hizmetlerinizi gelecek vizyonunuzdan ayırın. Taslağı kontrol edip onaylayın.
        </p>
        <div className="strategy-brand-fields strategy-brand-document">
          {DOCUMENT_FIELDS.map(([key, label]) => (
            <label key={key} className="strategy-field" htmlFor={`brand-document-${key}`}>
              <span className="strategy-field-label">{label}</span>
              <textarea
                id={`brand-document-${key}`}
                className="strategy-textarea"
                rows={6}
                value={value.document[key]}
                maxLength={3000}
                disabled={disabled}
                onChange={(event) =>
                  onChange({
                    ...value,
                    document: {
                      ...value.document,
                      [key]: event.target.value,
                    },
                  })
                }
              />
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}
