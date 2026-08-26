import { useState } from "react";

export default function LogoUploader({
  currentLogoUrl,
  onUpload,
  isUploading,
  disabled = false,
}) {
  const [preview, setPreview] = useState(null);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPreview(URL.createObjectURL(file));
    onUpload(file);
  };

  const displayUrl = preview || currentLogoUrl;

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-gray-700">Logo</label>
      <div className="flex items-center gap-4">
        <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-gray-50">
          {displayUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={displayUrl}
              alt="Brand logo"
              className="h-full w-full object-contain"
            />
          ) : (
            <span className="text-xs text-gray-400">No logo</span>
          )}
        </div>
        {!disabled && (
          <label className="cursor-pointer rounded-lg border border-gray-300 px-3.5 py-2 text-sm font-medium text-gray-700 transition hover:border-primary-300">
            {isUploading ? "Uploading…" : "Upload logo"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/svg+xml,image/webp"
              onChange={handleFileChange}
              className="hidden"
              disabled={isUploading}
            />
          </label>
        )}
      </div>
      {!disabled && (
        <p className="text-xs text-gray-400">
          PNG, JPEG, SVG, or WEBP. Up to 5MB.
        </p>
      )}
    </div>
  );
}
