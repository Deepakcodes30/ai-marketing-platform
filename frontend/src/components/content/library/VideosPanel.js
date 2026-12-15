// Moved here from its own page (/videos): the videos panel of Content > Library. The page body is unchanged apart from the page frame, so nothing it did is lost.
import { useState, useEffect } from 'react';
import QualityBadge from '../QualityBadge';
import { useSelector } from 'react-redux';
import { useGetVideosQuery, useDeleteVideoMutation } from '../../../store/api/videoApi';
import Notice from '../../common/Notice';
import Spinner from '../../common/Spinner';
import AdUseControl from '../AdUseControl';
import CreateFlow from '../create/CreateFlow';
import JumpToList from '../create/JumpToList';
import PublishCarousel from '../PublishCarousel';
import { canPublishVideo, hasPendingWithin, PENDING_POLL_MS } from '../../../utils/carouselPublish';

function VideoCard({ video, organizationId }) {
  const [deleteVideo, { isLoading: deleting }] = useDeleteVideoMutation();
  const [posting, setPosting] = useState(false);

  return (
    <div id={`video-${video.id}`} data-video-card={video.id} className="scroll-mt-24 rounded-2xl bg-white p-4 shadow-sm">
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

      {canPublishVideo(video) && (posting ? (
        <>
          <PublishCarousel kind="video" video={video} organizationId={organizationId} idPrefix={`video-${video.id}`} />
          <button type="button" onClick={() => setPosting(false)} className="mt-2 text-xs text-gray-400 hover:text-gray-600">Close</button>
        </>
      ) : (
        <button type="button" data-post-video onClick={() => setPosting(true)} className="mt-3 w-full rounded-lg bg-primary-500 px-3 py-2 text-sm font-medium text-white hover:bg-primary-600">Post this video</button>
      ))}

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
  // a video still being made is asked about again every few seconds, so it appears when it is done without reloading the page
  const [pollMs, setPollMs] = useState(0);
  const { data, isLoading: videosLoading } = useGetVideosQuery(activeOrganizationId, { skip: !activeOrganizationId, pollingInterval: pollMs });
  const videos = data?.videos || [];
  useEffect(() => { setPollMs(hasPendingWithin(data?.videos) ? PENDING_POLL_MS : 0); }, [data]);

  return (
    <>
      <p data-panel-intro className="text-sm text-gray-500">A slideshow-style video built from a script&apos;s scenes — pan/zoom, transitions, captions, and optional voiceover. Or upload your own video and let the AI write the caption.</p>
      <JumpToList href="#your-videos" label="Your videos" count={videos.length} />
      <Notice message="This is not photorealistic AI video — scenes render as clean typographic cards, honestly representing the shot rather than faking footage. Voiceover uses a newly wired TTS provider; the first real attempt is the true test, same as Creative Studio's image generation." />

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <CreateFlow type="video" />
      </div>

      <div className="mt-8">
        <h2 id="your-videos" className="mb-3 scroll-mt-20 font-display text-lg font-semibold text-ink-900">Your videos</h2>
        {videosLoading ? <div className="flex justify-center py-8"><Spinner /></div> : videos.length === 0 ? (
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
