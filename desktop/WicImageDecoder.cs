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

    [DllImport("shlwapi.dll")]
    private static extern IntPtr SHCreateMemStream([In] byte[] pInit, uint cbInit);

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
        [PreserveSig] int CreateDecoderFromFilename([MarshalAs(UnmanagedType.LPWStr)] string wzFilename, IntPtr pguidVendor, uint dwDesiredAccess, uint metadataOptions, out IWICBitmapDecoder ppIDecoder);
        [PreserveSig] int CreateDecoderFromStream(IStream pIStream, IntPtr pguidVendor, uint metadataOptions, out IWICBitmapDecoder ppIDecoder);
        [PreserveSig] int CreateDecoderFromFileHandle(IntPtr hFile, IntPtr pguidVendor, uint metadataOptions, out IWICBitmapDecoder ppIDecoder);
        [PreserveSig] int CreateComponentInfo(ref Guid clsidComponent, out IntPtr ppIInfo);
        [PreserveSig] int CreateDecoder(ref Guid guidContainerFormat, IntPtr pguidVendor, out IWICBitmapDecoder ppIDecoder);
        [PreserveSig] int CreateEncoder(ref Guid guidContainerFormat, IntPtr pguidVendor, out IntPtr ppIEncoder);
        [PreserveSig] int CreatePalette(out IntPtr ppIPalette);
        [PreserveSig] int CreateFormatConverter(out IWICFormatConverter ppIFormatConverter);
    }

    [ComImport, Guid("9EDDE9E7-8DEE-47ea-99DF-E6FAF2ED44BF"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IWICBitmapDecoder
    {
        [PreserveSig] int QueryCapability(IStream pIStream, out uint pdwCapability);
        [PreserveSig] int Initialize(IStream pIStream, uint cacheOptions);
        [PreserveSig] int GetContainerFormat(out Guid pguidContainerFormat);
        [PreserveSig] int GetDecoderInfo(out IntPtr ppIDecoderInfo);
        [PreserveSig] int CopyPalette(IntPtr pIPalette);
        [PreserveSig] int GetMetadataQueryReader(out IntPtr ppIMetadataQueryReader);
        [PreserveSig] int GetPreview(out IntPtr ppIBitmapSource);
        [PreserveSig] int GetColorContexts(uint cCount, IntPtr ppIColorContexts, out uint pcActualCount);
        [PreserveSig] int GetThumbnail(out IntPtr ppIThumbnail);
        [PreserveSig] int GetFrameCount(out uint pCount);
        [PreserveSig] int GetFrame(uint index, out IWICBitmapFrameDecode ppIBitmapFrame);
    }

    [ComImport, Guid("00000120-a8f2-4877-ba0a-fd2b6645fb94"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IWICBitmapSource
    {
        [PreserveSig] int GetSize(out uint puiWidth, out uint puiHeight);
        [PreserveSig] int GetPixelFormat(out Guid pPixelFormat);
        [PreserveSig] int GetResolution(out double pDpiX, out double pDpiY);
        [PreserveSig] int CopyPalette(IntPtr pIPalette);
        [PreserveSig] int CopyPixels(IntPtr prc, uint cbStride, uint cbBufferSize, IntPtr pbBuffer);
    }

    [ComImport, Guid("3B16811B-6A43-4ec9-A813-3D930C13B940"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IWICBitmapFrameDecode : IWICBitmapSource
    {
        [PreserveSig] new int GetSize(out uint puiWidth, out uint puiHeight);
        [PreserveSig] new int GetPixelFormat(out Guid pPixelFormat);
        [PreserveSig] new int GetResolution(out double pDpiX, out double pDpiY);
        [PreserveSig] new int CopyPalette(IntPtr pIPalette);
        [PreserveSig] new int CopyPixels(IntPtr prc, uint cbStride, uint cbBufferSize, IntPtr pbBuffer);
    }

    [ComImport, Guid("00000301-a8f2-4877-ba0a-fd2b6645fb94"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IWICFormatConverter : IWICBitmapSource
    {
        [PreserveSig] new int GetSize(out uint puiWidth, out uint puiHeight);
        [PreserveSig] new int GetPixelFormat(out Guid pPixelFormat);
        [PreserveSig] new int GetResolution(out double pDpiX, out double pDpiY);
        [PreserveSig] new int CopyPalette(IntPtr pIPalette);
        [PreserveSig] new int CopyPixels(IntPtr prc, uint cbStride, uint cbBufferSize, IntPtr pbBuffer);
        [PreserveSig] int Initialize(IWICBitmapSource pISource, ref Guid dstFormat, uint dither, IntPtr pIPalette, double alphaThresholdPercent, uint paletteTranslate);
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
            IntPtr stmPtr = SHCreateMemStream(rawBytes, (uint)rawBytes.Length);
            if (stmPtr == IntPtr.Zero) return null;
            stream = (IStream)Marshal.GetObjectForIUnknown(stmPtr);
            Marshal.Release(stmPtr);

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
            using var bmp = new Bitmap((int)w, (int)h, PixelFormat.Format32bppArgb);
            var bd = bmp.LockBits(new Rectangle(0, 0, (int)w, (int)h), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
            try
            {
                hr = converter.CopyPixels(IntPtr.Zero, (uint)bd.Stride, (uint)(bd.Stride * (int)h), bd.Scan0);
                if (hr < 0) return null;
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
