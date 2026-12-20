"use client";

import { Button, IconButton, ui } from "@/components/ui";
import { IconArrow, IconRetry, IconX } from "@/components/ui/icons";
import { charactersJson, downloadText, fileStem } from "@/studio/exporters";
import { canEncodeVideoHere, percent, useExport } from "@/studio/export/state";
import { useStudio } from "@/studio/store";

/** The Export step's primary action: Download, a quiet percentage while the video renders, or Retry. */
export default function ExportAction() {
  const format = useExport((x) => (x.format === "video" && !canEncodeVideoHere() ? "characters" : x.format));
  const job = useExport((x) => x.job);
  const exportVideo = useExport((x) => x.exportVideo);
  const cancel = useExport((x) => x.cancel);
  const hasSpecs = useStudio((x) => x.project.cast.some((c) => c.spec));
  const hasFilm = useStudio((x) => x.project.scenes.some((sc) => sc.status === "ready"));

  const startVideo = () => void exportVideo(useStudio.getState().project);

  if (job.status === "running") {
    return (
      <>
        <span className={ui.wait} role="status" aria-live="polite" aria-label={`Exporting, ${percent(job.done, job.total)}%`}>
          {percent(job.done, job.total)}%
        </span>
        <IconButton variant="square" label="Cancel export" onClick={cancel}>
          <IconX />
        </IconButton>
      </>
    );
  }

  if (job.status === "failed" && format === "video") {
    return (
      <>
        <span role="alert">{job.message}</span>
        <Button onClick={startVideo}>
          Retry
          <IconRetry />
        </Button>
      </>
    );
  }

  const disabled =
    format === "video" ? !hasFilm || !canEncodeVideoHere() : format === "characters" ? !hasSpecs : true;
  return (
    <Button
      disabled={disabled}
      onClick={() => {
        if (format === "video") startVideo();
        else if (format === "characters") {
          const p = useStudio.getState().project;
          downloadText(`${fileStem(p)}-characters.json`, charactersJson(p));
        }
      }}
    >
      Download
      <IconArrow />
    </Button>
  );
}
