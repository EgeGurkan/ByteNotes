using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;

namespace ByteNotes;

/// <summary>
/// Decodes extended image formats (JXL, HEIC, HEIF, WEBP, TIFF, ICO, BMP, GIF, JPG, PNG)
/// to PNG bytes using Windows Imaging Component (WIC) with System.Drawing fallback.
/// </summary>
internal static class WicImageDecoder
{
    private static readonly Guid CLSID_WICImagingFactory = new("cacaf262-9370-4615-a13b-9f5539da4c0a");
    private static readonly Guid GUID_WICPixelFormat32bppBGRA = new("6fddc324-4e03-4bfe-b185-3d77768dc90f");

    [DllImport("shlwapi.dll", PreserveSig = false)]
    private static extern void SHCreateMemStream([In] byte[] pInit, uint cbInit, [MarshalAs(UnmanagedType.Interface)] out IStream ppstm);

    [DllImport("ole32.dll")]
    private static extern int CoCreateInstance(
        [In] ref Guid rclsid,
        IntPtr pUnkOuter,
        uint dwClsContext,
        [In] ref Guid riid,
        [MarshalAs(UnmanagedType.Interface)] out object ppv);

    [ComImport, Guid("ec5ec8a9-c395-4314-9c77-54d7a935ff70"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IWICImagingFactory
    {
        int CreateDecoderFromFilename([MarshalAs(UnmanagedType.LPWStr)] string wzFilename, IntPtr pguidVendor, uint dwDesiredAccess, uint metadataOptions, out IWICBitmapDecoder ppIDecoder);
        int CreateDecoderFromStream(IStream pIStream, IntPtr pguidVendor, uint metadataOptions, out IWICBitmapDecoder ppIDecoder);
        int CreateDecoderFromFileHandle(IntPtr hFile, IntPtr pguidVendor, uint metadataOptions, out IWICBitmapDecoder ppIDecoder);
        int CreateComponentInfo(ref Guid clsidComponent, out IntPtr ppIInfo);
        int CreateDecoder(ref Guid guidContainerFormat, IntPtr pguidVendor, out IWICBitmapDecoder ppIDecoder);
        int CreateEncoder(ref Guid guidContainerFormat, IntPtr pguidVendor, out IntPtr ppIEncoder);
        int CreatePalette(out IntPtr ppIPalette);
        int CreateFormatConverter(out IWICFormatConverter ppIFormatConverter);
    }

    [ComImport, Guid("9EDDE9E7-8DEE-47ea-99DF-E6FAF2ED44BF"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IWICBitmapDecoder
    {
        int QueryCapability(IStream pIStream, out uint pdwCapability);
        int Initialize(IStream pIStream, uint cacheOptions);
        int GetContainerFormat(out Guid pguidContainerFormat);
        int GetDecoderInfo(out IntPtr ppIDecoderInfo);
        int CopyPalette(IntPtr pIPalette);
        int GetMetadataQueryReader(out IntPtr ppIMetadataQueryReader);
        int GetPreview(out IntPtr ppIBitmapSource);
        int GetColorContexts(uint cCount, IntPtr ppIColorContexts, out uint pcActualCount);
        int GetThumbnail(out IntPtr ppIThumbnail);
        int GetFrameCount(out uint pCount);
        int GetFrame(uint index, out IWICBitmapFrameDecode ppIBitmapFrame);
    }

    [ComImport, Guid("00000120-a8f2-4877-ba0a-fd2b6645fb94"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IWICBitmapSource
    {
        int GetSize(out uint puiWidth, out uint puiHeight);
        int GetPixelFormat(out Guid pPixelFormat);
        int GetResolution(out double pDpiX, out double pDpiY);
        int CopyPalette(IntPtr pIPalette);
        int CopyPixels(IntPtr prc, uint cbStride, uint cbBufferSize, [Out] byte[] pbBuffer);
    }

    [ComImport, Guid("3B16811B-6A43-4ec9-A813-3D930C13B940"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IWICBitmapFrameDecode : IWICBitmapSource
    {
        new int GetSize(out uint puiWidth, out uint puiHeight);
        new int GetPixelFormat(out Guid pPixelFormat);
        new int GetResolution(out double pDpiX, out double pDpiY);
        new int CopyPalette(IntPtr pIPalette);
        new int CopyPixels(IntPtr prc, uint cbStride, uint cbBufferSize, [Out] byte[] pbBuffer);
    }

    [ComImport, Guid("00000301-a8f2-4877-ba0a-fd2b6645fb94"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IWICFormatConverter : IWICBitmapSource
    {
        new int GetSize(out uint puiWidth, out uint puiHeight);
        new int GetPixelFormat(out Guid pPixelFormat);
        new int GetResolution(out double pDpiX, out double pDpiY);
        new int CopyPalette(IntPtr pIPalette);
        new int CopyPixels(IntPtr prc, uint cbStride, uint cbBufferSize, [Out] byte[] pbBuffer);
        int Initialize(IWICBitmapSource pISource, ref Guid dstFormat, uint dither, IntPtr pIPalette, double alphaThresholdPercent, uint paletteTranslate);
    }

    public static byte[]? DecodeToPng(byte[] rawBytes)
    {
        if (rawBytes == null || rawBytes.Length == 0) return null;

        // 1. Try WIC (supports JXL, HEIC, HEIF, WEBP, TIFF, ICO, BMP, GIF, JPG, PNG via Windows codecs)
        try
        {
            var png = TryDecodeViaWic(rawBytes);
            if (png != null && png.Length > 0) return png;
        }
        catch { }

        // 2. Fallback: System.Drawing (GDI+ handles ICO, BMP, TIFF, GIF, JPG, PNG)
        try
        {
            using var ms = new MemoryStream(rawBytes);
            using var img = Image.FromStream(ms);
            using var outMs = new MemoryStream();
            img.Save(outMs, ImageFormat.Png);
            return outMs.ToArray();
        }
        catch { }

        return null;
    }

    private static byte[]? TryDecodeViaWic(byte[] rawBytes)
    {
        IStream? stream = null;
        IWICImagingFactory? factory = null;
        IWICBitmapDecoder? decoder = null;
        IWICBitmapFrameDecode? frame = null;
        IWICFormatConverter? converter = null;
        try
        {
            SHCreateMemStream(rawBytes, (uint)rawBytes.Length, out stream);
            if (stream == null) return null;

            var clsid = CLSID_WICImagingFactory;
            var iid = typeof(IWICImagingFactory).GUID;
            int hr = CoCreateInstance(ref clsid, IntPtr.Zero, 1 /* CLSCTX_INPROC_SERVER */, ref iid, out var obj);
            if (hr < 0 || obj is not IWICImagingFactory f) return null;
            factory = f;

            hr = factory.CreateDecoderFromStream(stream, IntPtr.Zero, 1 /* WICDecodeMetadataCacheOnLoad */, out decoder);
            if (hr < 0 || decoder == null) return null;

            hr = decoder.GetFrame(0, out frame);
            if (hr < 0 || frame == null) return null;

            hr = frame.GetSize(out uint w, out uint h);
            if (hr < 0 || w == 0 || h == 0 || w > 16384 || h > 16384) return null;

            hr = factory.CreateFormatConverter(out converter);
            if (hr < 0 || converter == null) return null;

            var dstFmt = GUID_WICPixelFormat32bppBGRA;
            hr = converter.Initialize(frame, ref dstFmt, 0, IntPtr.Zero, 0.0, 0);
            if (hr < 0) return null;

            uint stride = w * 4;
            uint bufSize = stride * h;
            var pixels = new byte[bufSize];
            hr = converter.CopyPixels(IntPtr.Zero, stride, bufSize, pixels);
            if (hr < 0) return null;

            using var bmp = new Bitmap((int)w, (int)h, PixelFormat.Format32bppArgb);
            var bd = bmp.LockBits(new Rectangle(0, 0, (int)w, (int)h), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
            try
            {
                if (bd.Stride == stride)
                {
                    Marshal.Copy(pixels, 0, bd.Scan0, pixels.Length);
                }
                else
                {
                    for (int y = 0; y < (int)h; y++)
                        Marshal.Copy(pixels, y * (int)stride, IntPtr.Add(bd.Scan0, y * bd.Stride), (int)stride);
                }
            }
            finally { bmp.UnlockBits(bd); }

            using var outMs = new MemoryStream();
            bmp.Save(outMs, ImageFormat.Png);
            return outMs.ToArray();
        }
        finally
        {
            if (converter != null) Marshal.ReleaseComObject(converter);
            if (frame != null) Marshal.ReleaseComObject(frame);
            if (decoder != null) Marshal.ReleaseComObject(decoder);
            if (factory != null) Marshal.ReleaseComObject(factory);
            if (stream != null) Marshal.ReleaseComObject(stream);
        }
    }
}
