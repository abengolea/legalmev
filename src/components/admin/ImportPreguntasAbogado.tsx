'use client';

import { useRef, useState } from 'react';
import { auth } from '@/lib/firebase';
import { safeResJson } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FileUp, Loader2 } from 'lucide-react';
import type { DestinatarioPregunta } from '@/lib/audiencia-session-types';

type ImportPreguntasAbogadoProps = {
  sessionId: string | null;
  disabled?: boolean;
  hasTestigoActivo: boolean;
  onExtracted: (preguntas: string[], destinatario: DestinatarioPregunta) => void;
  ensureConsent: (then: () => void) => void;
};

export function ImportPreguntasAbogado({
  sessionId,
  disabled,
  hasTestigoActivo,
  onExtracted,
  ensureConsent,
}: ImportPreguntasAbogadoProps) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [paste, setPaste] = useState('');
  const [destinatario, setDestinatario] = useState<DestinatarioPregunta>(
    hasTestigoActivo ? 'testigo' : 'todos'
  );
  const [loading, setLoading] = useState(false);

  const runImport = async (opts: { file?: File; texto?: string }) => {
    if (!sessionId) {
      toast({
        variant: 'destructive',
        title: 'Cargá el expediente primero',
        description: 'Las preguntas se agregan a esta audiencia.',
      });
      return;
    }
    if (destinatario === 'testigo' && !hasTestigoActivo) {
      toast({
        variant: 'destructive',
        title: 'Elegí un declarante',
        description: 'Seleccioná a quién van las preguntas, o cargalas «A todos».',
      });
      return;
    }

    setLoading(true);
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('Sesión requerida');
      const token = await user.getIdToken();
      let res: Response;
      if (opts.file) {
        const form = new FormData();
        form.append('file', opts.file);
        res = await fetch(
          `/api/admin/audiencia-copilot/sessions/${sessionId}/import-preguntas`,
          { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form }
        );
      } else {
        res = await fetch(
          `/api/admin/audiencia-copilot/sessions/${sessionId}/import-preguntas`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ texto: opts.texto }),
          }
        );
      }
      const json = await safeResJson<{
        ok: boolean;
        preguntas?: string[];
        count?: number;
        error?: string;
      }>(res);
      if (!json.ok || !json.preguntas?.length) {
        throw new Error(json.error || 'No se detectaron preguntas');
      }
      onExtracted(json.preguntas, destinatario);
      setPaste('');
      setOpen(false);
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'No se pudieron cargar las preguntas',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full"
        disabled={disabled || loading || !sessionId}
        onClick={() => setOpen((v) => !v)}
      >
        {loading ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <FileUp className="mr-2 h-4 w-4" />
        )}
        Cargar preguntas del abogado
      </Button>

      {open && (
        <div className="space-y-2 rounded-lg border border-dashed border-primary/40 bg-primary/5 p-3">
          <p className="text-xs text-muted-foreground">
            PDF con texto seleccionable o .txt. Si está en Word, exportalo a PDF o pegá el
            cuestionario. No pisa las sugerencias de la IA: se suman.
          </p>
          <Tabs
            value={destinatario}
            onValueChange={(v) => setDestinatario(v as DestinatarioPregunta)}
          >
            <TabsList className="h-8 w-full grid grid-cols-2">
              <TabsTrigger value="testigo" className="text-xs" disabled={!hasTestigoActivo}>
                Al testigo
              </TabsTrigger>
              <TabsTrigger value="todos" className="text-xs">
                A todos
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,application/pdf,.txt,.md,text/plain,text/markdown"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) ensureConsent(() => void runImport({ file }));
            }}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-full"
            disabled={loading}
            onClick={() => ensureConsent(() => fileRef.current?.click())}
          >
            <FileUp className="mr-2 h-4 w-4" />
            Elegir PDF o .txt
          </Button>
          <Textarea
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder="O pegá acá el cuestionario, una pregunta por renglón o numeradas (1., 2., 3.)"
            className="min-h-[88px] resize-y text-sm bg-background"
            disabled={loading}
          />
          <Button
            type="button"
            size="sm"
            className="w-full"
            disabled={loading || !paste.trim()}
            onClick={() => ensureConsent(() => void runImport({ texto: paste }))}
          >
            Cargar texto pegado
          </Button>
        </div>
      )}
    </div>
  );
}
