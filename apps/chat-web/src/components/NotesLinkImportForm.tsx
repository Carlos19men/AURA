import { useState, type FormEvent } from 'react';
import type { NotionConnection } from '../hooks/useNotionConnection';
import { SavedNotionToken } from './SavedNotionToken';

const LINKS_ENDPOINT = '/api/g1/syncnotes/links';

const LINK_COPY = {
  TITLE: 'Importar desde enlace',
  DESCRIPTION: 'Registra un documento compartido de Google Docs o una página de Notion.',
  URL_LABEL: 'Enlace del documento',
  URL_PLACEHOLDER: 'https://docs.google.com/document/d/... o https://www.notion.so/...',
  TOKEN_LABEL: 'Token de integración de Notion',
  TOKEN_HELP:
    'Crea una integración interna en Notion (Configuración > Integraciones), copia su token secreto y comparte la página con esa integración usando "Conectar con".',
  TOKEN_PLACEHOLDER: 'ntn_...',
  SUBMIT: 'Registrar enlace',
  SUBMITTING: 'Registrando...',
  SUCCESS: 'Enlace registrado y seleccionado para importar.',
  ERROR_INVALID_URL: 'Solo se permiten enlaces HTTPS válidos de Google Docs o Notion.',
  ERROR_TOKEN_REQUIRED: 'Ingresa el token de tu integración de Notion para importar esta página.',
  ERROR_NOT_SHARED:
    'El documento no está compartido para lectura o la integración de Notion no tiene acceso.',
  ERROR_TOO_LARGE: 'El documento excede el tamaño máximo permitido.',
  ERROR_TOO_SHORT: 'El documento es demasiado corto: debe tener al menos 1 KB de texto.',
  ERROR_TIMEOUT: 'La descarga del documento tardó demasiado. Intenta de nuevo.',
  ERROR_GENERIC: 'No se pudo registrar el enlace. Verifica la URL e intenta de nuevo.',
} as const;

const ERROR_BY_CODE: Record<string, string> = {
  LINK_INVALID_URL: LINK_COPY.ERROR_INVALID_URL,
  LINK_NOTION_TOKEN_REQUIRED: LINK_COPY.ERROR_TOKEN_REQUIRED,
  LINK_NOT_SHARED: LINK_COPY.ERROR_NOT_SHARED,
  LINK_TOO_LARGE: LINK_COPY.ERROR_TOO_LARGE,
  LINK_TOO_SHORT: LINK_COPY.ERROR_TOO_SHORT,
  LINK_UPSTREAM_TIMEOUT: LINK_COPY.ERROR_TIMEOUT,
};

/** Mirrors the hosts accepted by chat-api. */
const NOTION_HOSTS = new Set([
  'www.notion.so',
  'notion.so',
  'app.notion.com',
  'www.notion.com',
  'notion.com',
]);

function isNotionUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    return NOTION_HOSTS.has(host) || host.endsWith('.notion.site');
  } catch {
    return false;
  }
}

export interface NotesLinkImportFormProps {
  onRegistered: (document: { documentId: string; fileName: string }) => void;
  isBlocked?: boolean;
  notion?: NotionConnection;
}

/** Form for registering a shared Google Doc or Notion page as private Markdown study material. */
export function NotesLinkImportForm({
  onRegistered,
  isBlocked = false,
  notion,
}: NotesLinkImportFormProps) {
  const [url, setUrl] = useState('');
  const [notionToken, setNotionToken] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isNotion = isNotionUrl(url);
  const showNotionToken = isNotion && !notion?.saved;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (showNotionToken && notionToken.trim().length === 0) {
      setErrorMessage(LINK_COPY.ERROR_TOKEN_REQUIRED);
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = showNotionToken
        ? { url: url.trim(), notionToken: notionToken.trim() }
        : { url: url.trim() };
      const response = await fetch(LINKS_ENDPOINT, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const body = (await response.json().catch(() => ({}))) as {
        code?: string;
        documentId?: string;
        fileName?: string;
      };

      if (!response.ok) {
        const message =
          (typeof body.code === 'string' && ERROR_BY_CODE[body.code]) || LINK_COPY.ERROR_GENERIC;
        setErrorMessage(message);
        return;
      }

      if (typeof body.documentId === 'string' && typeof body.fileName === 'string') {
        onRegistered({ documentId: body.documentId, fileName: body.fileName });
        setSuccessMessage(LINK_COPY.SUCCESS);
        setNotionToken('');
        void notion?.refresh();
      }
    } catch {
      setErrorMessage(LINK_COPY.ERROR_GENERIC);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="notes-import-section" aria-label={LINK_COPY.TITLE}>
      <h2 className="notes-import-heading">{LINK_COPY.TITLE}</h2>
      <p className="helper-text">{LINK_COPY.DESCRIPTION}</p>
      <form className="document-upload-form" onSubmit={(event) => void handleSubmit(event)}>
        <label className="message-form-label" htmlFor="notes-link-url">
          {LINK_COPY.URL_LABEL}
        </label>
        <input
          className="document-upload-select"
          id="notes-link-url"
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder={LINK_COPY.URL_PLACEHOLDER}
          disabled={isBlocked || isSubmitting}
          required
        />
        {isNotion && notion?.saved ? (
          <SavedNotionToken onForget={() => void notion.forget()} />
        ) : null}
        {showNotionToken ? (
          <div>
            <label className="message-form-label" htmlFor="notes-link-notion-token">
              {LINK_COPY.TOKEN_LABEL}
            </label>
            <p className="helper-text">{LINK_COPY.TOKEN_HELP}</p>
            <input
              className="document-upload-select"
              id="notes-link-notion-token"
              type="password"
              value={notionToken}
              onChange={(event) => setNotionToken(event.target.value)}
              placeholder={LINK_COPY.TOKEN_PLACEHOLDER}
              disabled={isBlocked || isSubmitting}
              autoComplete="off"
              required
            />
          </div>
        ) : null}
        <button
          type="submit"
          className="button button-primary"
          disabled={isBlocked || isSubmitting || url.trim().length === 0}
        >
          {isSubmitting ? LINK_COPY.SUBMITTING : LINK_COPY.SUBMIT}
        </button>
      </form>
      {errorMessage ? <p role="alert">{errorMessage}</p> : null}
      {successMessage ? <p role="status">{successMessage}</p> : null}
    </section>
  );
}
