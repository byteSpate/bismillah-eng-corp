import { RiImageLine } from '@remixicon/react';
import { useRef } from 'react';
import { Button, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { logoUrl } from '../api';
import { useUploadLogo } from '../queries';

/** The logo printed on every document: a preview on white, as on paper, and one button to change it. */
export function LogoField({ fileId }: { fileId: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadLogo();
  return (
    <section aria-labelledby="company-logo" className="flex flex-col gap-2">
      <h2 id="company-logo" className="text-sm font-medium">
        Logo
      </h2>
      <div className="flex items-center gap-4">
        {fileId ? (
          <img src={logoUrl(fileId)} alt="Company logo" className="size-20 rounded-lg bg-foreground object-contain p-2" />
        ) : (
          <div className="flex size-20 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground">
            <RiImageLine size={24} aria-hidden />
          </div>
        )}
        <div className="flex flex-col items-start gap-2">
          <input
            ref={input}
            type="file"
            accept=".png,.jpg,.jpeg"
            className="sr-only"
            aria-label="Logo file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              upload.mutate(file, { onSuccess: () => toast.success('Logo saved'), onError: (err) => showError(err) });
            }}
          />
          <Button variant="outline" size="sm" disabled={upload.isPending} onClick={() => input.current?.click()}>
            {upload.isPending ? 'Uploading…' : fileId ? 'Change logo' : 'Upload logo'}
          </Button>
          <p className="text-xs text-muted-foreground">PNG or JPG, up to 1000 × 1000 pixels and 1 MB.</p>
        </div>
      </div>
    </section>
  );
}
