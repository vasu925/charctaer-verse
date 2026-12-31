import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import { Globe, ImagePlus, Lock, Save, Trash2, Upload, Volume2 } from 'lucide-react';
import { Character, VoiceName } from '../types';
import { CURATED_PORTRAITS } from '../data/characters';
import {
  DIALOGUE_EFFECT_PRESETS,
  LIMITS,
  VOICE_OPTIONS,
  VOICE_STYLE_PRESETS,
  isValidAvatarUrl,
} from '../lib/validation';
import { saveCharacter } from '../lib/firebase';
import { getAuthHeaders } from '../lib/api';
import { readApiJson } from '../lib/apiResponse';
import { uploadCustomImage, uploadImageBlob } from '../lib/media';
import { speakCharacterText } from '../lib/voice';
import { AvatarImage } from './AvatarImage';

interface StudioViewProps {
  userId: string | null;
  editingCharacter: Character | null;
  onSaved: (character: Character) => void;
  onCancelEdit: () => void;
  onRequireAuth: (reason: string) => void;
}

const PORTRAIT_STYLES = [
  'Editorial documentary portrait photography, 35mm film grain',
  'Warm sunlit studio portrait, refined magazine aesthetic',
  'Moody chiaroscuro night portrait, shallow depth of field',
  'Painterly digital concept portrait, rich oil texture',
];

export function StudioView({
  userId,
  editingCharacter,
  onSaved,
  onCancelEdit,
  onRequireAuth,
}: StudioViewProps) {
  const [name, setName] = useState(editingCharacter?.name || '');
  const [tagline, setTagline] = useState(editingCharacter?.tagline || '');
  const [personalityType, setPersonalityType] = useState(
    editingCharacter?.category || ''
  );
  const [personality, setPersonality] = useState(editingCharacter?.personality || '');
  const [background, setBackground] = useState(editingCharacter?.background || '');
  const [dialogueStyle, setDialogueStyle] = useState(editingCharacter?.dialogueStyle || '');
  const [intro, setIntro] = useState(editingCharacter?.intro || '');
  const [greeting, setGreeting] = useState(editingCharacter?.greeting || '');
  const [voiceName, setVoiceName] = useState<VoiceName>(editingCharacter?.voiceName || 'Kore');
  const [voiceStyle, setVoiceStyle] = useState(
    editingCharacter?.voiceStyle || 'Warm, gentle, conversational'
  );
  const [avatarUrl, setAvatarUrl] = useState(
    editingCharacter?.avatarUrl || CURATED_PORTRAITS[0].url
  );
  const [chatBackgroundUrl, setChatBackgroundUrl] = useState(
    editingCharacter?.chatBackgroundUrl || ''
  );
  const [isPublic, setIsPublic] = useState(editingCharacter?.isPublic ?? true);

  const [portraitPrompt, setPortraitPrompt] = useState('');
  const [portraitStyle, setPortraitStyle] = useState(PORTRAIT_STYLES[0]);
  const [generatingImg, setGeneratingImg] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingBg, setUploadingBg] = useState(false);
  const [imgError, setImgError] = useState('');
  const [bgError, setBgError] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [previewingVoice, setPreviewingVoice] = useState(false);

  const avatarFileRef = useRef<HTMLInputElement | null>(null);
  const bgFileRef = useRef<HTMLInputElement | null>(null);

  const handleUploadAvatar = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!userId) {
      onRequireAuth('Sign in to upload a custom character image.');
      return;
    }
    setUploadingAvatar(true);
    setImgError('');
    try {
      const url = await uploadCustomImage(file);
      setAvatarUrl(url);
    } catch (err) {
      setImgError(err instanceof Error ? err.message : 'Could not upload profile image.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleUploadBackground = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!userId) {
      onRequireAuth('Sign in to upload a custom chat background.');
      return;
    }
    setUploadingBg(true);
    setBgError('');
    try {
      const url = await uploadCustomImage(file);
      setChatBackgroundUrl(url);
    } catch (err) {
      setBgError(err instanceof Error ? err.message : 'Could not upload background image.');
    } finally {
      setUploadingBg(false);
    }
  };

  const handleGeneratePortrait = async () => {
    if (!userId) {
      onRequireAuth('Sign in to generate custom character portraits.');
      return;
    }
    const promptText =
      portraitPrompt.trim() ||
      `${name.trim() || 'character'}, ${tagline.trim()}, ${personality.slice(0, 120)}`;
    if (!promptText.trim()) {
      setImgError('Describe how your character looks before generating a portrait.');
      return;
    }

    setGeneratingImg(true);
    setImgError('');
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/images/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt: promptText,
          name: name.trim(),
          style: portraitStyle,
        }),
      });
      if (!res.ok) {
        const data = await readApiJson<{ error?: string }>(res);
        throw new Error(data.error || 'Portrait generation failed.');
      }
      const imageBlob = await res.blob();
      const imageUrl = await uploadImageBlob(imageBlob, 'generated-portrait');
      setAvatarUrl(imageUrl);
    } catch (err) {
      setImgError(err instanceof Error ? err.message : 'Portrait generation failed.');
    } finally {
      setGeneratingImg(false);
    }
  };

  const handlePreviewVoice = async () => {
    if (previewingVoice) return;
    setPreviewingVoice(true);
    await speakCharacterText(
      greeting.trim() || `Hello, I am ${name.trim() || 'your new character'}. Glad to meet you.`,
      voiceName,
      voiceStyle,
      undefined,
      () => setPreviewingVoice(false)
    );
  };

  const appendDialoguePreset = (preset: string) => {
    setDialogueStyle((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return preset;
      if (trimmed.toLowerCase().includes(preset.toLowerCase())) return prev;
      return `${trimmed}. ${preset}`.slice(0, LIMITS.dialogueStyleMax);
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!userId) {
      onRequireAuth('Sign in to save your custom AI character to your account.');
      return;
    }

    setFormError('');
    if (!name.trim()) return setFormError('Please enter a character name.');
    if (!tagline.trim()) return setFormError('Please enter a short tagline.');
    if (personality.trim().length < LIMITS.personalityMin) {
      return setFormError(
        `Description & personality needs at least ${LIMITS.personalityMin} characters.`
      );
    }
    if (background.trim().length < LIMITS.backgroundMin) {
      return setFormError(`Background story needs at least ${LIMITS.backgroundMin} characters.`);
    }
    if (greeting.trim().length < LIMITS.greetingMin) {
      return setFormError('Please add an opening message.');
    }
    if (!isValidAvatarUrl(avatarUrl)) {
      return setFormError(
        'Profile image must be an uploaded image, generated portrait, curated portrait, or https:// URL.'
      );
    }
    if (chatBackgroundUrl.trim() && !isValidAvatarUrl(chatBackgroundUrl)) {
      return setFormError('Chat background must be an uploaded image or an https:// URL.');
    }

    setSaving(true);
    try {
      const saved = await saveCharacter(
        userId,
        {
          name: name.trim(),
          tagline: tagline.trim(),
          category: personalityType.trim() || 'Custom',
          personality: personality.trim(),
          background: background.trim(),
          dialogueStyle: dialogueStyle.trim(),
          intro: intro.trim(),
          greeting: greeting.trim(),
          voiceName,
          voiceStyle: voiceStyle.trim() || 'Warm, gentle, conversational',
          avatarUrl: avatarUrl.trim(),
          chatBackgroundUrl: chatBackgroundUrl.trim(),
          isPublic,
        },
        editingCharacter?.id
      );
      onSaved(saved);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save character.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="max-w-[1240px] mx-auto px-6 py-12 pb-24">
      <div className="mb-10 pb-8 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#E5A93C] mb-2">Character studio</p>
          <h1 className="font-display text-4xl font-medium tracking-tight text-[#F4F3EF]">
            {editingCharacter ? `Edit ${editingCharacter.name}` : 'Create a character'}
          </h1>
          <p className="text-sm text-[#A1A1AA] mt-2 max-w-xl">
            Customize their name, voice, description, dialogue style, intro, opening message, profile picture, chat background, and visibility.
          </p>
        </div>
        {editingCharacter && (
          <button
            type="button"
            onClick={onCancelEdit}
            className="px-4 py-2 text-xs font-medium text-[#D4D4D8] border border-white/15 rounded-lg hover:bg-white/5 transition-colors cursor-pointer self-start"
          >
            Cancel edit
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Left: Profile Picture & Chat Background */}
        <div className="lg:col-span-5 space-y-6">
          <div className="aspect-[3/4] w-full rounded-2xl overflow-hidden border border-white/10 bg-[#121215] relative">
            <AvatarImage
              src={avatarUrl}
              alt={name || 'Character portrait preview'}
              name={name || 'Vesper'}
              className="w-full h-full"
            />
            <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-black/85 via-black/35 to-transparent">
              <p className="font-display text-2xl text-[#F4F3EF] truncate">
                {name.trim() || 'Untitled character'}
              </p>
              <p className="text-xs text-[#D4D4D8] truncate mt-0.5">
                {tagline.trim() || `${personalityType.trim() || 'Custom'} · ${voiceName} voice`}
              </p>
            </div>
          </div>

          {/* Profile image controls */}
          <div className="p-5 bg-[#121215] border border-white/[0.08] rounded-2xl space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F4F3EF]">Profile picture</h2>
              <span className="text-[11px] text-[#71717A]">PNG, JPG, WebP, GIF</span>
            </div>

            <input
              ref={avatarFileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(e) => void handleUploadAvatar(e)}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => avatarFileRef.current?.click()}
              disabled={uploadingAvatar}
              className="w-full py-2.5 px-4 bg-[#1B1B21] hover:bg-[#25252E] text-[#F4F3EF] border border-white/15 text-xs font-medium rounded-lg transition-colors disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4" />
              {uploadingAvatar ? 'Uploading image...' : 'Upload custom image'}
            </button>

            <div className="pt-3 border-t border-white/[0.06] space-y-3">
              <p className="text-xs text-[#A1A1AA]">Or generate an AI portrait</p>
              <textarea
                rows={2}
                value={portraitPrompt}
                onChange={(e) => setPortraitPrompt(e.target.value)}
                maxLength={600}
                placeholder="e.g., A warm-eyed botanist in a linen jacket inside a misty greenhouse"
                className="w-full px-3.5 py-2.5 text-xs bg-[#09090B] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C]"
              />
              <select
                value={portraitStyle}
                onChange={(e) => setPortraitStyle(e.target.value)}
                aria-label="Portrait visual style"
                className="w-full px-3 py-2 text-xs bg-[#09090B] border border-white/10 rounded-lg text-[#D4D4D8] focus:outline-none focus:border-[#E5A93C]"
              >
                {PORTRAIT_STYLES.map((style) => (
                  <option key={style} value={style}>
                    {style}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleGeneratePortrait()}
                disabled={generatingImg}
                className="w-full py-2.5 px-4 bg-[#E5A93C] text-[#09090B] text-xs font-semibold rounded-lg hover:bg-[#F2B705] transition-colors disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <ImagePlus className="w-4 h-4" />
                {generatingImg ? 'Generating portrait...' : 'Generate portrait'}
              </button>
            </div>

            {imgError && <p className="text-xs text-rose-400 leading-relaxed">{imgError}</p>}

            <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
              <p className="text-xs text-[#A1A1AA]">Or pick a curated portrait</p>
              <div className="grid grid-cols-6 gap-2">
                {CURATED_PORTRAITS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => setAvatarUrl(preset.url)}
                    aria-label={`Use ${preset.label} portrait`}
                    className={`aspect-square rounded-lg overflow-hidden border transition-colors cursor-pointer ${
                      avatarUrl === preset.url
                        ? 'border-[#E5A93C]'
                        : 'border-white/10 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={preset.url}
                      alt={preset.label}
                      className="w-full h-full object-cover object-top"
                    />
                  </button>
                ))}
              </div>
              <input
                type="url"
                value={avatarUrl.startsWith('https://') ? avatarUrl : ''}
                onChange={(e) => {
                  if (e.target.value) setAvatarUrl(e.target.value);
                }}
                placeholder="Or paste an https:// image URL"
                className="w-full px-3 py-2 text-xs bg-[#09090B] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C]"
              />
            </div>
          </div>

          {/* Chat background image controls */}
          <div className="p-5 bg-[#121215] border border-white/[0.08] rounded-2xl space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F4F3EF]">Chat background image</h2>
              {chatBackgroundUrl && (
                <button
                  type="button"
                  onClick={() => setChatBackgroundUrl('')}
                  className="text-xs text-rose-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Remove
                </button>
              )}
            </div>
            <p className="text-xs text-[#71717A] leading-relaxed">
              Optional backdrop displayed behind your chat messages. Users can adjust dimness and blur in chat settings.
            </p>

            {chatBackgroundUrl && (
              <div className="relative h-32 rounded-xl overflow-hidden border border-white/10 bg-[#09090B]">
                <img
                  src={chatBackgroundUrl}
                  alt="Chat background preview"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-black/45 flex items-end p-3">
                  <span className="text-[11px] text-[#E4E4E7]">Background preview</span>
                </div>
              </div>
            )}

            <input
              ref={bgFileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(e) => void handleUploadBackground(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => bgFileRef.current?.click()}
              disabled={uploadingBg}
              className="w-full py-2.5 px-4 bg-[#1B1B21] hover:bg-[#25252E] text-[#F4F3EF] border border-white/15 text-xs font-medium rounded-lg transition-colors disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4" />
              {uploadingBg ? 'Uploading background...' : 'Upload background image'}
            </button>

            <input
              type="url"
              value={chatBackgroundUrl.startsWith('https://') ? chatBackgroundUrl : ''}
              onChange={(e) => setChatBackgroundUrl(e.target.value)}
              placeholder="Or paste an https:// background image URL"
              className="w-full px-3 py-2 text-xs bg-[#09090B] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C]"
            />
            {bgError && <p className="text-xs text-rose-400 leading-relaxed">{bgError}</p>}
          </div>
        </div>

        {/* Right: Identity, Dialogue, Intro, Voices, Visibility */}
        <div className="lg:col-span-7 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label htmlFor="char-name" className="block text-xs text-[#A1A1AA] mb-1.5">
                Character name
              </label>
              <input
                id="char-name"
                type="text"
                required
                maxLength={LIMITS.characterNameMax}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Clara Lindholm"
                className="w-full px-3.5 py-2.5 text-sm bg-[#121215] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C]"
              />
            </div>

            <div>
              <label htmlFor="char-personality-type" className="block text-xs text-[#A1A1AA] mb-1.5">
                Personality trait / dynamic <span className="text-[#52525B]">(optional)</span>
              </label>
              <input
                id="char-personality-type"
                type="text"
                maxLength={LIMITS.categoryMax}
                value={personalityType}
                onChange={(e) => setPersonalityType(e.target.value)}
                placeholder="e.g., Dominant, Submissive, Playful, Bold, Mysterious..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#121215] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="char-tagline" className="block text-xs text-[#A1A1AA] mb-1.5">
              Tagline
            </label>
            <input
              id="char-tagline"
              type="text"
              required
              maxLength={LIMITS.taglineMax}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="e.g., Midnight jazz pianist with a sharp tongue"
              className="w-full px-3.5 py-2.5 text-sm bg-[#121215] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C]"
            />
          </div>

          <div>
            <label htmlFor="char-personality" className="block text-xs text-[#A1A1AA] mb-1.5">
              Description &amp; personality
            </label>
            <textarea
              id="char-personality"
              required
              rows={4}
              maxLength={LIMITS.personalityMax}
              value={personality}
              onChange={(e) => setPersonality(e.target.value)}
              placeholder="Describe who they are, their traits, flaws, humor, worldview, and how they react to the user."
              className="w-full px-3.5 py-2.5 text-sm bg-[#121215] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C] leading-relaxed"
            />
          </div>

          <div>
            <label htmlFor="char-background" className="block text-xs text-[#A1A1AA] mb-1.5">
              Background story
            </label>
            <textarea
              id="char-background"
              required
              rows={3}
              maxLength={LIMITS.backgroundMax}
              value={background}
              onChange={(e) => setBackground(e.target.value)}
              placeholder="Where do they come from? What shaped their world and relationships?"
              className="w-full px-3.5 py-2.5 text-sm bg-[#121215] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C] leading-relaxed"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="char-dialogue" className="block text-xs text-[#A1A1AA]">
              Dialogue effect &amp; style
            </label>
            <textarea
              id="char-dialogue"
              rows={3}
              maxLength={LIMITS.dialogueStyleMax}
              value={dialogueStyle}
              onChange={(e) => setDialogueStyle(e.target.value)}
              placeholder="How should their replies feel? e.g., Playful banter, *action cues*, dramatic pauses, slang, poetic phrasing, or raw emotional tone."
              className="w-full px-3.5 py-2.5 text-sm bg-[#121215] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C] leading-relaxed"
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {DIALOGUE_EFFECT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => appendDialoguePreset(preset)}
                  className="px-2.5 py-1 text-[11px] text-[#D4D4D8] bg-[#141418] border border-white/[0.08] rounded-md hover:border-[#E5A93C]/50 hover:text-[#F4F3EF] transition-colors cursor-pointer"
                >
                  + {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="char-intro" className="block text-xs text-[#A1A1AA] mb-1.5">
              Intro scenario
            </label>
            <textarea
              id="char-intro"
              rows={2}
              maxLength={LIMITS.introMax}
              value={intro}
              onChange={(e) => setIntro(e.target.value)}
              placeholder="Set the scene before the conversation begins (shown above the opening message)."
              className="w-full px-3.5 py-2.5 text-sm bg-[#121215] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C] leading-relaxed"
            />
          </div>

          <div>
            <label htmlFor="char-greeting" className="block text-xs text-[#A1A1AA] mb-1.5">
              Opening message
            </label>
            <textarea
              id="char-greeting"
              required
              rows={2}
              maxLength={LIMITS.greetingMax}
              value={greeting}
              onChange={(e) => setGreeting(e.target.value)}
              placeholder="The very first message they say when a chat opens."
              className="w-full px-3.5 py-2.5 text-sm bg-[#121215] border border-white/10 rounded-lg text-[#F4F3EF] placeholder:text-[#52525B] focus:outline-none focus:border-[#E5A93C]"
            />
          </div>

          {/* Voices */}
          <div className="p-5 bg-[#121215] border border-white/[0.08] rounded-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F4F3EF]">Voice</h2>
              <button
                type="button"
                onClick={() => void handlePreviewVoice()}
                disabled={previewingVoice}
                className="text-xs text-[#E5A93C] hover:underline inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Volume2 className="w-3.5 h-3.5" />
                {previewingVoice ? 'Playing...' : 'Preview voice'}
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {VOICE_OPTIONS.map((v) => (
                <button
                  key={v.value}
                  type="button"
                  onClick={() => setVoiceName(v.value)}
                  className={`p-2.5 text-left rounded-lg border transition-colors cursor-pointer ${
                    voiceName === v.value
                      ? 'border-[#E5A93C] bg-[#E5A93C]/10 text-[#F4F3EF]'
                      : 'border-white/10 bg-[#09090B] text-[#A1A1AA] hover:text-[#F4F3EF]'
                  }`}
                >
                  <p className="text-xs font-medium">{v.label}</p>
                  <p className="text-[11px] text-[#71717A] mt-0.5 line-clamp-1">{v.description}</p>
                </button>
              ))}
            </div>
            <div className="space-y-2">
              <label htmlFor="char-voice-style" className="block text-xs text-[#A1A1AA]">
                Vocal delivery notes
              </label>
              <input
                id="char-voice-style"
                type="text"
                maxLength={LIMITS.voiceStyleMax}
                value={voiceStyle}
                onChange={(e) => setVoiceStyle(e.target.value)}
                className="w-full px-3.5 py-2 text-xs bg-[#09090B] border border-white/10 rounded-lg text-[#F4F3EF] focus:outline-none focus:border-[#E5A93C]"
              />
              <div className="flex flex-wrap gap-1.5">
                {VOICE_STYLE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setVoiceStyle(preset)}
                    className={`px-2.5 py-1 text-[11px] rounded-md border transition-colors cursor-pointer ${
                      voiceStyle === preset
                        ? 'border-[#E5A93C] text-[#E5A93C] bg-[#E5A93C]/10'
                        : 'border-white/[0.08] text-[#A1A1AA] bg-[#09090B] hover:text-[#F4F3EF]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Visibility: Public vs Private */}
          <div className="space-y-2.5">
            <p className="text-xs text-[#A1A1AA]">Visibility</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setIsPublic(true)}
                className={`p-4 text-left rounded-xl border transition-colors cursor-pointer flex items-start gap-3 ${
                  isPublic
                    ? 'border-[#E5A93C] bg-[#E5A93C]/10'
                    : 'border-white/10 bg-[#121215] hover:border-white/25'
                }`}
              >
                <Globe
                  className={`w-4 h-4 mt-0.5 shrink-0 ${isPublic ? 'text-[#E5A93C]' : 'text-[#A1A1AA]'}`}
                />
                <div>
                  <p className="text-sm font-medium text-[#F4F3EF]">Visible to everyone</p>
                  <p className="text-xs text-[#A1A1AA] mt-0.5">
                    Anyone can find and chat with this character in Discover.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setIsPublic(false)}
                className={`p-4 text-left rounded-xl border transition-colors cursor-pointer flex items-start gap-3 ${
                  !isPublic
                    ? 'border-[#E5A93C] bg-[#E5A93C]/10'
                    : 'border-white/10 bg-[#121215] hover:border-white/25'
                }`}
              >
                <Lock
                  className={`w-4 h-4 mt-0.5 shrink-0 ${!isPublic ? 'text-[#E5A93C]' : 'text-[#A1A1AA]'}`}
                />
                <div>
                  <p className="text-sm font-medium text-[#F4F3EF]">Private</p>
                  <p className="text-xs text-[#A1A1AA] mt-0.5">
                    Only you can see and chat with this character from your profile.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {formError && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-4 py-2.5">
              {formError}
            </p>
          )}

          <div className="flex items-center gap-4 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-3 text-sm font-semibold bg-[#E5A93C] text-[#09090B] rounded-lg hover:bg-[#F2B705] transition-colors disabled:opacity-60 cursor-pointer inline-flex items-center gap-2"
            >
              <Save className="w-4 h-4" />
              {saving
                ? 'Saving...'
                : editingCharacter
                  ? 'Save changes'
                  : 'Create & start chatting'}
            </button>
          </div>
        </div>
      </form>
    </main>
  );
}
