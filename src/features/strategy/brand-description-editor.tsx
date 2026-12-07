'use client';

import type { BrandDocumentProvenance } from '@/lib/strategy-brand-brief';
import type { SiteSource } from '@/lib/brand-description';

function safeExternalUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function BrandDescriptionEditor({
  value,
  onChange,
  editing,
  onEdit,
  onDoneEditing,
  disabled = false,
  placeholderText,
  provenance,
  sources,
  warnings,
}: {
  value: string;
  onChange: (value: string) => void;
  editing: boolean;
  onEdit: () => void;
  onDoneEditing?: () => void;
  disabled?: boolean;
  placeholderText?: string;
  provenance: BrandDocumentProvenance | null;
  sources: SiteSource[];
  warnings: string[];
}) {
  return (
    <section
      className="strategy-description-editor"
      aria-label="Marka Değer Vaadi ve Niş Özeti"
    >
      <div className="strategy-description-header">
        <h4>Marka Değer Vaadi &amp; Niş Özeti</h4>
        {!editing ? (
          <button
            type="button"
            className="button secondary text-xs"
            onClick={onEdit}
            disabled={disabled}
          >
            Düzenle
          </button>
        ) : onDoneEditing ? (
          <button
            type="button"
            className="button secondary text-xs"
            onClick={onDoneEditing}
            disabled={disabled}
          >
            Önizleme
          </button>
        ) : null}
      </div>

      {editing ? (
        <label className="strategy-field" htmlFor="brand-description-text">
          <span className="strategy-field-label">Marka açıklaması</span>
          <textarea
            id="brand-description-text"
            className="strategy-textarea"
            rows={18}
            maxLength={20000}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            disabled={disabled}
          />
        </label>
      ) : (
        <div className="strategy-description-preview">
          {value || placeholderText || 'Marka açıklaması hazırlanıyor…'}
        </div>
      )}

      {warnings.length > 0 && (
        <p className="strategy-brand-help" role="status">
          {warnings.join(' ')}
        </p>
      )}

      {(provenance || sources.length > 0) && (
        <details className="strategy-description-details">
          <summary>Üretim ayrıntıları</summary>
          {provenance && (
            <>
              <p>
                Tek çağrıda uzman yönergeleriyle sentez · Model: {provenance.model}
              </p>
              <ul className="strategy-provenance-list">
                {provenance.specialists.map((source) => (
                  <li key={source.slug}>
                    <strong>{source.name}</strong> · <code>{source.source}</code> ·{' '}
                    <code>{source.fingerprint}</code>
                  </li>
                ))}
              </ul>
            </>
          )}
          {sources.length > 0 && (
            <ul className="strategy-provenance-list">
              {sources.map((source) => {
                const href = safeExternalUrl(source.url);
                return (
                  <li key={source.url}>
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        {source.title || source.url}
                      </a>
                    ) : (
                      <span>{source.title || source.url}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </details>
      )}
    </section>
  );
}
