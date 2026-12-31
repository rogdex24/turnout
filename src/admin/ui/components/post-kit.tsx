import { useEffect, useState } from "react";
import { ErrorAlert } from "@/components/page";
import { Button } from "@/components/ui/button";
import { WhatsAppMessage } from "@/components/whatsapp-message";
import { CAPTION_MAX, postKit, type Slide } from "../lib/post-kit";
import { HEIGHT, type SlideColors, slidePng, WIDTH } from "../lib/slide";
import type { Edition } from "../types";

/** The slides as the files they are saved as, or why there are none. */
function useSlides(slides: Slide[], colors: SlideColors): { urls: string[]; error?: string } {
  const [state, setState] = useState<{ urls: string[]; error?: string }>({ urls: [] });
  // The words are what a drawing depends on, and every render makes the array anew.
  const words = JSON.stringify([slides, colors]);
  useEffect(() => {
    let urls: string[] = [];
    let gone = false;
    const [drawn, inks] = JSON.parse(words) as [Slide[], SlideColors];
    Promise.all(drawn.map((slide, index) => slidePng(slide, index, inks)))
      .then((files) => {
        if (gone) return;
        urls = files.map((file) => URL.createObjectURL(file));
        setState({ urls });
      })
      .catch((caught) => !gone && setState({ urls: [], error: caught instanceof Error ? caught.message : String(caught) }));
    return () => {
      gone = true;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [words]);
  return state;
}

/** Chromium starts at most ten downloads in a second and drops the rest without a word. */
const SAVE_GAP_MS = 150;

function Slides({ slides, slug, colors }: { slides: Slide[]; slug: string; colors: SlideColors }) {
  const { urls, error } = useSlides(slides, colors);
  const [saving, setSaving] = useState<"ready" | "saving" | "saved">("ready");
  const save = async () => {
    setSaving("saving");
    for (const [index, url] of urls.entries()) {
      const link = document.createElement("a");
      link.href = url;
      link.download = `${slug}-${String(index + 1).padStart(2, "0")}.png`;
      link.click();
      await new Promise((resolve) => setTimeout(resolve, SAVE_GAP_MS));
    }
    setSaving("saved");
  };
  return (
    <section>
      <h4 className="mb-2 text-sm font-medium">{`Instagram slides, ${slides.length}`}</h4>
      {error && <ErrorAlert error={error} />}
      <ol className="mb-2 flex gap-2 overflow-x-auto pb-2">
        {slides.map((slide, index) => (
          <li key={slide.alt} className="bg-muted aspect-4/5 w-44 shrink-0 overflow-hidden rounded-md">
            {urls[index] && <img src={urls[index]} alt={slide.alt} width={WIDTH} height={HEIGHT} className="h-full w-full" />}
          </li>
        ))}
      </ol>
      <Button disabled={urls.length < slides.length || saving === "saving"} onClick={() => void save()}>
        Download slides
      </Button>
      <p role="status" className="text-muted-foreground mt-1 text-xs">
        {saving === "saving" && `Saving ${slides.length} files.`}
        {saving === "saved" &&
          `${slides.length} files, numbered in order. If only one came, let this page save several files and press again.`}
      </p>
    </section>
  );
}

/** Ready to post: the texts and slides of a saved edition. We post nothing ourselves. */
export function PostKit({ edition, site, colors }: { edition: Edition; site: string | null; colors: SlideColors }) {
  const { whatsapp, instagram, linesDropped, slides, warnings } = postKit(edition, site);
  const over = instagram.length - CAPTION_MAX;
  return (
    <section className="mt-8">
      <h3 className="mb-2 font-medium">Ready to post</h3>
      {warnings.length > 0 && (
        <ul className="mb-4 max-w-2xl list-disc rounded-md border py-3 pr-3 pl-7 text-sm">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      <div className="mb-6 flex flex-wrap items-start gap-6">
        <section>
          <h4 className="mb-2 text-sm font-medium">WhatsApp Channel</h4>
          <WhatsAppMessage key={whatsapp} text={whatsapp} />
        </section>
        <section>
          <h4 className="mb-2 text-sm font-medium">{`Instagram caption, ${instagram.length} of ${CAPTION_MAX}`}</h4>
          {linesDropped > 0 && (
            <p className="mb-2 max-w-md text-sm">
              {`It was too long, so ${linesDropped === 1 ? "the last pick has" : `the last ${linesDropped} picks have`} no line here.`}
              {over > 0 && ` It is still ${over} characters too long: shorten it by hand.`}
            </p>
          )}
          <WhatsAppMessage key={instagram} text={instagram} label="Copy caption" />
        </section>
      </div>
      <Slides key={JSON.stringify(slides)} slides={slides} slug={edition.slug} colors={colors} />
    </section>
  );
}
