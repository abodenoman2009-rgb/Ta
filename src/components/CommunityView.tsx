import { useState } from 'react';
import { Flag, Heart, MessageCircle, Send, UserPlus } from 'lucide-react';
import { UI_COPY } from '../domain/i18n';
import type { CommunityComment, CommunityPost, UiLanguage, UserProfile } from '../domain/types';

interface CommunityViewProps {
  lang: UiLanguage;
  profile: UserProfile;
  posts: CommunityPost[];
  commentsByPost: Record<string, CommunityComment[]>;
  onCreatePost: (content: string) => Promise<void>;
  onToggleLike: (post: CommunityPost) => Promise<void>;
  onLoadComments: (postId: string) => Promise<void>;
  onAddComment: (postId: string, content: string) => Promise<void>;
  onReportPost: (postId: string, reason: string) => Promise<void>;
}

export function CommunityView({
  lang,
  profile,
  posts,
  commentsByPost,
  onCreatePost,
  onToggleLike,
  onLoadComments,
  onAddComment,
  onReportPost,
}: CommunityViewProps) {
  const t = UI_COPY[lang];
  const [content, setContent] = useState('');
  const [posting, setPosting] = useState(false);
  const [openCommentsFor, setOpenCommentsFor] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [following, setFollowing] = useState<string[]>([]);
  const [reportedIds, setReportedIds] = useState<string[]>([]);

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim() || posting) return;
    setPosting(true);
    try {
      await onCreatePost(content.trim());
      setContent('');
    } finally {
      setPosting(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50">{t.communityTitle}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {lang === 'ar'
            ? 'شارك كتاباتك بالإنجليزية وتفاعل مع تعليقات المتعلمين الآخرين.'
            : 'Share short English reflections, practice writing, and encourage fellow learners.'}
        </p>
      </div>

      {/* Composer */}
      <form
        onSubmit={handlePublish}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
      >
        <div className="text-xs text-slate-500 dark:text-slate-400">
          {profile.displayName} · {profile.level}
        </div>
        <textarea
          rows={3}
          required
          dir="ltr"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={
            lang === 'ar'
              ? 'اكتب فقرة قصيرة بالإنجليزية عما تعلمته اليوم...'
              : 'Write a few sentences in English about what you practiced today...'
          }
          className="w-full px-4 py-3 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={posting || !content.trim()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 rounded-lg"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{t.publishPost}</span>
          </button>
        </div>
      </form>

      {/* Posts Feed */}
      <div className="space-y-4">
        {posts.map((post) => {
          const isFollowing = following.includes(post.authorUid);
          const comments = commentsByPost[post.id] || [];
          const commentsOpen = openCommentsFor === post.id;

          return (
            <article
              key={post.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">{post.authorName}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                    {post.authorLevel} · {new Date(post.createdAt).toLocaleDateString()}
                  </div>
                </div>
                {post.authorUid !== profile.uid && (
                  <button
                    type="button"
                    onClick={() =>
                      setFollowing((prev) =>
                        prev.includes(post.authorUid)
                          ? prev.filter((id) => id !== post.authorUid)
                          : [...prev, post.authorUid]
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border ${
                      isFollowing
                        ? 'border-teal-600 text-teal-700 dark:text-teal-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{isFollowing ? (lang === 'ar' ? 'متابع' : 'Following') : (lang === 'ar' ? 'متابعة' : 'Follow')}</span>
                  </button>
                )}
              </div>

              <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed" dir="ltr">
                {post.content}
              </p>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onToggleLike(post)}
                    className={`inline-flex items-center gap-1.5 hover:text-rose-600 ${
                      post.likedByMe ? 'text-rose-600 font-semibold' : ''
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${post.likedByMe ? 'fill-current' : ''}`} />
                    <span className="font-mono-tabular">{post.likesCount}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (commentsOpen) {
                        setOpenCommentsFor(null);
                      } else {
                        setOpenCommentsFor(post.id);
                        await onLoadComments(post.id);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 hover:text-teal-700"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span className="font-mono-tabular">{post.commentsCount}</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={reportedIds.includes(post.id)}
                  onClick={async () => {
                    await onReportPost(post.id, 'Community guideline review requested');
                    setReportedIds((prev) => [...prev, post.id]);
                  }}
                  className="inline-flex items-center gap-1 hover:text-rose-600 disabled:opacity-50"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>{reportedIds.includes(post.id) ? (lang === 'ar' ? 'تم الإبلاغ' : 'Reported') : (lang === 'ar' ? 'إبلاغ' : 'Report')}</span>
                </button>
              </div>

              {commentsOpen && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  {comments.map((c) => (
                    <div key={c.id} className="text-xs bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 me-2">{c.authorName}:</span>
                      <span className="text-slate-700 dark:text-slate-300" dir="ltr">{c.content}</span>
                    </div>
                  ))}
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!commentDraft.trim()) return;
                      await onAddComment(post.id, commentDraft.trim());
                      setCommentDraft('');
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      dir="ltr"
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      placeholder={lang === 'ar' ? 'أضف تعليقًا...' : 'Add a comment...'}
                      className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg"
                    >
                      {t.sendMessage}
                    </button>
                  </form>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
