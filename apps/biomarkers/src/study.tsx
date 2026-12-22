import { useState } from "react"
import { formatDate } from "./labs"
import { Icon, ProviderLogo } from "./icons"
import type { Study } from "./records"
import "./study.css"

function ImageViewer({ study }: { study: Study }) {
  const [index, setIndex] = useState(0)
  const middle = (i: number) => Math.floor(study.series[i].images.length / 2)
  const [frame, setFrame] = useState(() => middle(0))
  const series = study.series[index]
  const image = series.images[frame]
  const multiple = series.images.length > 1
  const label = multiple ? "Slice" : "View"
  const position = multiple ? frame : index
  const count = multiple ? series.images.length : study.series.length
  function move(next: number) {
    if (multiple) setFrame(next)
    else setIndex(next)
  }
  return (
    <section className="card study-viewer" aria-label="Study images">
      <div className="viewer-bar">
        <select
          aria-label={multiple ? "Image series" : "X-ray view"}
          value={index}
          onChange={(event) => {
            const next = Number(event.target.value)
            setIndex(next)
            setFrame(middle(next))
          }}
        >
          {study.series.map(({ title }, i) => (
            <option value={i} key={i}>
              {title}
            </option>
          ))}
        </select>
        <a href={image} target="_blank" rel="noreferrer">
          Full size <Icon name="external" size={15} />
        </a>
      </div>
      <div className="study-image">
        <img src={image} alt={series.title + " · " + label + " " + (position + 1)} />
      </div>
      <div className="viewer-bar image-controls">
        <button
          aria-label={"Previous " + label.toLowerCase()}
          disabled={position === 0}
          onClick={() => move(position - 1)}
        >
          <Icon name="next" size={16} />
        </button>
        <input
          type="range"
          min={1}
          max={count}
          value={position + 1}
          aria-label={label}
          aria-valuetext={label + " " + (position + 1) + " of " + count}
          onChange={(event) => move(event.target.valueAsNumber - 1)}
        />
        <output>
          {position + 1} / {count}
        </output>
        <button
          aria-label={"Next " + label.toLowerCase()}
          disabled={position === count - 1}
          onClick={() => move(position + 1)}
        >
          <Icon name="next" size={16} />
        </button>
      </div>
    </section>
  )
}

export function StudyDetails({ study }: { study: Study }) {
  const [doc] = study.documents
  return (
    <div className="study">
      <div className="card report-summary">
        <div className="row">
          <ProviderLogo source={study.source} />
          <div>
            {study.lab}
            <small>
              {formatDate(study.date)} · {study.description}
            </small>
          </div>
        </div>
      </div>
      {study.series.length > 0 && <ImageViewer study={study} />}
      {doc && (
        <section className="card study-viewer" aria-label="Documents">
          <div className="viewer-bar">
            <span>{study.series.length ? "Imaging report" : doc.title}</span>
            <a href={doc.href} target="_blank" rel="noreferrer">
              Open PDF <Icon name="external" size={15} />
            </a>
          </div>
          <iframe
            key={doc.href}
            title={doc.title}
            src={doc.href + "#view=FitH&navpanes=0"}
            loading="lazy"
          />
        </section>
      )}
    </div>
  )
}
