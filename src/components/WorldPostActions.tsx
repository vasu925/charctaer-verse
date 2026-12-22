import { FormEvent, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { Check, Copy, Heart, MessageCircle, Send, Trash2 } from 'lucide-react';
import { WorldComment } from '../types';
import {
  createWorldComment,
  deleteWorldComment,
  getTimeMs,
  getWorldPostEngagement,
  loadWorldComments,
  toggleWorldPostLike,
} from '../lib/firebase';
import { LIMITS } from '../lib/validation';
import { AvatarImage } from './AvatarImage';
import { FormattedText } from './FormattedText';

interface WorldPostActionsProps {
  postId: string;
  postContent: string;
  user: User | null;
  onRequireAuth: (reason: string) => void;
}

function formatCompactTime(ts: unknown): string {
  const ms = getTimeMs(ts);
  if (!ms) return 'Now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function WorldPostActions({
  postId,
  postContent,
  user,
  onRequireAuth,
}: WorldPostActionsProps) {
  const [likeCount, setLikeCount] = useState(0);
  const [liked, setLiked] = useState(false);
  const [togglingLike, setTogglingLike] = useState(false);
  const [commentCount, setCommentCount] = useState(0);

  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<WorldComment[]>([]);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void getWorldPostEngagement(postId, user?.uid || null).then((meta) => {
      if (!active) return;
      setLikeCount(meta.likeCount);
      setLiked(meta.liked);
      setCommentCount(meta.commentCount);
    });
    return () => {
      active = false;
    };
  }, [postId, user?.uid]);

  const handleToggleLike = async () => {
    if (!user) {
      onRequireAuth('Sign in to like posts in World.');
      return;
    }
    if (togglingLike) return;
    const prevLiked = liked;
    const prevCount = likeCount;
    setTogglingLike(true);
    setLiked(!prevLiked);
    setLikeCount(Math.max(0, prevCount + (prevLiked ? -1 : 1)));
    try {
      await toggleWorldPostLike(postId, user.uid, prevLiked);
    } catch {
      setLiked(prevLiked);
      setLikeCount(prevCount);
    } finally {
      setTogglingLike(false);
    }
  };

  const handleToggleComments = async () => {
    const nextOpen = !commentsOpen;
    setCommentsOpen(nextOpen);
    if (nextOpen && !commentsLoaded) {
      setLoadingComments(true);
      setError('');
      try {
        const list = await loadWorldComments(postId);
        setComments(list);
        setCommentCount(list.length);
        setCommentsLoaded(true);
      } catch {
        setError('Could not load comments.');
      } finally {
        setLoadingComments(false);
      }
    }
  };

  const handleSubmitComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth('Sign in to comment on World posts.');
      return;
    }
    const text = commentDraft.trim();
    if (!text || postingComment) return;
    setPostingComment(true);
    setError('');
    try {
      const saved = await createWorldComment(user, postId, text);
      setComments((prev) => [...prev, saved]);
      setCommentCount((c) => c + 1);
      setCommentDraft('');
    } catch {
      setError('Could not post comment.');
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await deleteWorldComment(postId, commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setCommentCount((c) => Math.max(0, c - 1));
    } catch {
      setError('Could not delete comment.');
    }
  };

  const handleCopy = () => {
    if (!postContent) return;
    void navigator.clipboard?.writeText(postContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="space-y-3 pt-1">
      {/* Action bar */}
      <div className="flex items-center gap-4 pt-1 border-t border-white/[0.05]">
        <button
          type="button"
          onClick={() => void handleToggleLike()}
          aria-label={liked ? 'Unlike post' : 'Like post'}
          className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
            liked ? 'text-rose-400' : 'text-[#8C8C96] hover:text-[#F4F3EF]'
          }`}
        >
          <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
          <span className="tabular-nums">{likeCount > 0 ? likeCount : 'Like'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleToggleComments()}
          aria-label="Toggle comments"
          className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
            commentsOpen ? 'text-[#E5A93C]' : 'text-[#8C8C96] hover:text-[#F4F3EF]'
          }`}
        >
          <MessageCircle className="w-4 h-4" />
          <span className="tabular-nums">{commentCount > 0 ? commentCount : 'Comment'}</span>
        </button>

        {postContent && (
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy post text"
            className="inline-flex items-center gap-1 text-xs text-[#8C8C96] hover:text-[#F4F3EF] transition-colors cursor-pointer ml-auto"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#E5A93C]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        )}
      </div>

      {/* Expandable Comments Thread */}
      {commentsOpen && (
        <div className="space-y-3 pt-1">
          {loadingComments ? (
            <p className="text-xs text-[#787882]">Loading comments...</p>
          ) : comments.length === 0 ? (
            <p className="text-xs text-[#6E6E78]">No comments yet. Start the thread.</p>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {comments.map((cmt) => {
                const isOwn = Boolean(user && cmt.ownerId === user.uid);
                return (
                  <div
                    key={cmt.id}
                    className="flex items-start gap-2.5 text-xs bg-[#0E0E12] rounded-xl px-3 py-2"
                  >
                    <AvatarImage
                      src={cmt.authorAvatar || ''}
                      alt={cmt.authorName}
                      name={cmt.authorName}
                      className="w-6 h-6 rounded-full shrink-0 mt-0.5"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#E4E4E7] truncate">
                          {cmt.authorName}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10.5px] text-[#6E6E78] tabular-nums">
                            {formatCompactTime(cmt.createdAt)}
                          </span>
                          {isOwn && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteComment(cmt.id)}
                              aria-label="Delete comment"
                              className="text-[#6E6E78] hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-[12.5px] text-[#D4D4D8] leading-relaxed whitespace-pre-wrap">
                        <FormattedText text={cmt.content} actionClassName="italic text-[#9A9AA4]" />
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <form onSubmit={handleSubmitComment} className="flex items-center gap-2">
            <input
              type="text"
              value={commentDraft}
              maxLength={LIMITS.worldCommentMax}
              onChange={(e) => setCommentDraft(e.target.value)}
              placeholder={user ? 'Write a comment...' : 'Sign in to comment...'}
              className="flex-1 px-3.5 py-2 text-xs bg-[#0B0B0D] border border-white/10 rounded-full text-[#F4F3EF] placeholder:text-[#62626C] focus:outline-none focus:border-[#E5A93C]"
            />
            <button
              type="submit"
              disabled={postingComment || (Boolean(user) && !commentDraft.trim())}
              aria-label="Send comment"
              className="w-8 h-8 flex items-center justify-center rounded-full bg-[#E5A93C] text-[#0B0B0D] hover:bg-[#F2B705] transition-colors shrink-0 cursor-pointer disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
