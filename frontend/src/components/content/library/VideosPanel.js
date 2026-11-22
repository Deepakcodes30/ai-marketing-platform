// Moved here from its own page (/videos): the videos panel of Content > Library. The page body is unchanged apart from the page frame, so nothing it did is lost.
import { useState } from 'react';
import QualityBadge from '../QualityBadge';
import { useSelector } from 'react-redux';
import { useGetVideosQuery, useGenerateVideoMutation, useDeleteVideoMutation } from '../../../store/api/videoApi';
import { useGetScriptsQuery } from '../../../store/api/scriptApi';
import TextField from '../../common/TextField';
import SelectField from '../../common/SelectField';
import Button from '../../common/Button';
import FormError from '../../common/FormError';
import Notice from '../../common/Notice';
import Spinner from '../../common/Spinner';
import AdUseControl from '../AdUseControl';

const SCRIPT_TYPES = [
  { value: 'reels', label: 'Reels' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'shorts', label: 'Shorts' },
  { value: 'ugc', label: 'UGC' },
  { value: 'founder_video', label: 'Founder video' },
  { value: 'product_demo', label: 'Product demonstration' },
  { value: 'educational', label: 'Educational' },
  { value: 'testimonial', label: 'Testimonial' },
];

function VideoCard({ video, organizationId }) {
  const [deleteVideo, { isLoading: deleting }] = useDeleteVideoMutation();

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <p className="truncate text-sm font-medium text-ink-900">{video.topic || 'Video'}</p>
        <button
          type="button"
          onClick={() => deleteVideo({ organizationId, videoId: video.id })}
          disabled={deleting}
          className="shrink-0 text-xs text-gray-400 hover:text-danger-500"
        >
          Delete
        </button>
      </div>

      {video.status === 'pending' && (
        <div className="flex h-56 items-center justify-center rounded-lg bg-gray-50">
          <Spinner />
        </div>
      )}
      {video.status === 'failed' && (
        <div className="rounded-lg bg-danger-50 p-3">
          <p className="text-xs font-medium text-danger-600">Generation failed</p>
          <p className="mt-1 text-xs text-danger-500">{video.errorMessage}</p>
        </div>
      )}
      {video.status === 'completed' && video.videoUrl && (
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <video src={video.videoUrl} controls className="w-full rounded-lg bg-black" />
      )}

      {video.status === 'completed' && <AdUseControl assetType="video" assetId={video.id} />}

      {video.status === 'completed' && video.qualityStatus && (
        <div className="mt-2" data-video-quality={video.qualityStatus}>
          <QualityBadge status={video.qualityStatus} reasons={video.quality?.reasons || []} />
          {video.quality?.notChecked?.length > 0 && <p className="mt-1 text-xs text-gray-400">Checked automatically: script, pacing, captions and the finished file. Not checked: what the pictures show.</p>}
        </div>
      )}

      <p className="mt-2 text-xs text-gray-400">
        {video.generationMethod === 'ai_reel' ? (
          <>
            Real AI-generated reel · {video.videoStyle} style
            {video.estimatedCostUsd != null && ` · ~$${Number(video.estimatedCostUsd).toFixed(2)}`}
          </>
        ) : (
          <>
            {video.scenes?.length || 0} scenes{video.hasVoiceover ? ' · with voiceover' : ' · silent, captions only'}
          </>
        )}
      </p>
    </div>
  );
}

export default function VideosPanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [mode, setMode] = useState('fresh'); // 'fresh' or 'existing'
  const [scriptId, setScriptId] = useState('');
  const [topic, setTopic] = useState('');
  const [scriptType, setScriptType] = useState('reels');
  const [includeVoiceover, setIncludeVoiceover] = useState(false);
  const [includeCaptions, setIncludeCaptions] = useState(true);
  const [musicFile, setMusicFile] = useState(null);

  const { data, isLoading: videosLoading } = useGetVideosQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: scriptsData } = useGetScriptsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateVideoMutation();

  if (videosLoading) return <div className="flex justify-center py-12"><Spinner /></div>;

  const videos = data?.videos || [];
  const scripts = scriptsData?.scripts || [];
  const canGenerate = mode === 'existing' ? !!scriptId : topic.trim().length >= 3;

  const handleGenerate = async (e) => {
    e.preventDefault();
    const formData = new FormData();
    if (mode === 'existing') {
      formData.append('scriptId', scriptId);
    } else {
      formData.append('topic', topic);
      formData.append('scriptType', scriptType);
    }
    formData.append('includeVoiceover', String(includeVoiceover));
    formData.append('includeCaptions', String(includeCaptions));
    if (musicFile) formData.append('music', musicFile);

    await generate({ organizationId: activeOrganizationId, formData });
    setTopic('');
    setMusicFile(null);
  };

  return (
    <>
      <p data-panel-intro className="text-sm text-gray-500">A slideshow-style video built from a script&apos;s scenes — pan/zoom, transitions, captions, and optional voiceover.</p>
      <Notice message="This is not photorealistic AI video — scenes render as clean typographic cards, honestly representing the shot rather than faking footage. Voiceover uses a newly wired TTS provider; the first real attempt is the true test, same as Creative Studio's image generation." />

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <form onSubmit={handleGenerate} className="flex flex-col gap-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMode('fresh')}
              className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${mode === 'fresh' ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-500'}`}
            >
              Generate a new script
            </button>
            {scripts.length > 0 && (
              <button
                type="button"
                onClick={() => setMode('existing')}
                className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${mode === 'existing' ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-500'}`}
              >
                Use an existing script
              </button>
            )}
          </div>

          {mode === 'fresh' ? (
            <div className="flex flex-wrap gap-4">
              <div className="flex-1 min-w-[220px]">
                <TextField
                  id="topic"
                  label="Topic"
                  placeholder="e.g. Why our warranty matters"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  required
                />
              </div>
              <div className="w-56">
                <SelectField
                  id="scriptType"
                  label="Script type"
                  options={SCRIPT_TYPES.map((t) => t.label)}
                  value={SCRIPT_TYPES.find((t) => t.value === scriptType)?.label}
                  onChange={(e) => {
                    const match = SCRIPT_TYPES.find((t) => t.label === e.target.value);
                    setScriptType(match?.value || 'reels');
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="w-72">
              <SelectField
                id="scriptId"
                label="Script"
                options={scripts.map((s) => s.topic || `Script #${s.id}`)}
                value={scripts.find((s) => String(s.id) === scriptId)?.topic || ''}
                onChange={(e) => {
                  const match = scripts.find((s) => (s.topic || `Script #${s.id}`) === e.target.value);
                  setScriptId(match ? String(match.id) : '');
                }}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2 text-sm text-gray-600">
              <input type="checkbox" checked={includeVoiceover} onChange={(e) => setIncludeVoiceover(e.target.checked)} />
              Include voiceover (via text-to-speech)
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-600">
              <input type="checkbox" checked={includeCaptions} onChange={(e) => setIncludeCaptions(e.target.checked)} />
              Burn in captions
            </label>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Background music (optional, your own licensed track)</label>
            <input
              type="file"
              accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/flac,.mp3,.wav,.m4a,.aac,.ogg,.flac"
              onChange={(e) => setMusicFile(e.target.files?.[0] || null)}
              className="text-sm text-gray-500"
            />
            <p className="mt-1 text-xs text-gray-400">MP3, WAV, M4A, AAC, OGG or FLAC — up to 15MB, 10 minutes.</p>
          </div>

          <FormError message={generateError?.data?.message} />
          <p className="text-xs text-gray-400">Generation can take a minute or two — script writing, image rendering, and video assembly all happen before this returns.</p>
          <Button type="submit" isLoading={generating} disabled={!canGenerate} className="w-fit">
            Generate video
          </Button>
        </form>
      </div>

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Your videos</h2>
        {videos.length === 0 ? (
          <p className="text-sm text-gray-400">No videos generated yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {videos.map((video) => (
              <VideoCard key={video.id} video={video} organizationId={activeOrganizationId} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
