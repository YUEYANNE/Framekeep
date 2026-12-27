# Framekeep 隐私政策 · Privacy Policy

适用于 Microsoft Edge 和 Google Chrome 上的「X 网页视频下载器 · Framekeep」1.6.0。下方附英文版。

## 我们处理哪些信息

Framekeep 帮助你保存有权下载的 X 视频，并在本机管理下载记录。扩展无需另建账号，没有开发者运营的数据服务器，不向开发者上传浏览记录、下载记录或视频。

首次使用时，工具栏弹窗会请你选择是否启用。得到同意后，扩展才会在支持的 X 和 Twitter 网页上启用视频识别。你可以在设置中停用，阻止新页面加载识别脚本。已打开的页面仍可能在本地识别视频，请刷新或关闭这些标签页以停止识别。

| 使用场景 | 处理的信息和用途 |
| --- | --- |
| 启用后浏览 X 或 Twitter 网页 | 为显示下载按钮、匹配画质和标记已下载的视频，扩展会自动在本机分析页面已加载的帖子数据、播放器信息和相关请求的响应，包括时间线、搜索、点赞、书签等页面。这可能发生在你点击下载之前。扩展在页面内存中暂存帖子和媒体编号、作者用户名、缩略图与视频地址、分辨率和码率等信息。 |
| 点击工具栏图标 | 扩展检查当前标签页的地址和标识，以决定显示网页内面板还是浏览器弹窗。在其他普通网页上，扩展仅在你点击时请求临时访问来显示面板。它不会保存这些网页的地址，也不会在这些网页上查找视频。 |
| 下载或查看记录 | 浏览器负责下载文件。扩展使用下载任务编号和状态核对结果，在本地保存媒体标识、帖子编号、作者用户名（如有）、文件名及完成时间。这些信息用于识别重复下载、搜索和返回原帖。搜索词仅用于本地筛选。 |
| 导入、导出与设置 | 仅在你选择导入时，扩展才读取你选中的 JSON 备份，或在浏览器下载列表中查找已完成的特定 X 视频，再按旧扩展标识筛选。扩展还在本地保存启用状态、画质偏好、相对下载目录、外观和透明度。 |

在 X 网页内，播放地址等媒体信息通过页面事件传给扩展的识别脚本，同一页面上的脚本也可能观察到这些事件。核对和导入下载任务时，浏览器可能返回完整文件路径和下载网址。扩展从中提取文件名和媒体标识，完成记录不保存完整路径或下载网址。

## 哪些请求会离开设备

- 点击下载或选择画质后，如果当前页面缺少视频地址，扩展可能通过 HTTPS 将帖子编号及其派生参数发送至 X 的公开嵌入服务 `cdn.syndication.twimg.com`。这次查询不携带 Cookie 或来源页地址。
- 如果仍缺少地址，扩展可能在后台标签页打开 `x.com` 原帖，地址包含帖子编号，有时还包含作者用户名。浏览器会像正常访问 X 一样使用现有登录状态，并可能留下浏览历史。扩展通常会在读取结束后关闭该临时标签页。点击记录中的「原帖」也会访问 X。
- 下载时，浏览器向 `video.twimg.com` 请求所选 MP4。与其他网络访问一样，X 及其内容分发服务可收到请求的资源地址、IP 地址及常规连接信息。这些服务按 [X 隐私政策](https://x.com/privacy) 处理数据。
- 点击隐私政策、源码或反馈链接会打开 GitHub。GitHub 会收到访问请求及常规连接信息，详见 [GitHub 隐私声明](https://docs.github.com/zh/site-policy/privacy-policies/github-general-privacy-statement)。扩展不会自动将本地下载记录附在链接中。

扩展不读取登录 Cookie、密码或授权请求头，不把视频地址交给外部解析服务。它不包含广告或使用情况统计，也不出售用户数据。Framekeep 遵循 [Chrome 网上应用店用户数据政策的有限使用要求](https://developer.chrome.com/docs/webstore/program-policies/limited-use)，将通过浏览器 API 获得的数据仅用于上述下载和记录管理功能，不用于广告、用户画像或信用评估。

## 如何查看、保留与删除

- 工具栏面板可以查看、搜索和导出下载记录，也可以修改设置。页面内的临时缓存随页面销毁而释放。下载任务在本机暂存，核实完成、取消或中断后移除待处理项。
- 完成记录和设置保存在当前浏览器配置的扩展存储中，没有自动过期时间。移动或删除视频、清空浏览器下载列表都不会清除已保存的标记。扩展不会自行跨浏览器同步。
- 扩展使用 AES-GCM 加密本地下载记录、待处理任务、画质偏好和保存目录。密钥设为不可导出，与密文一起保存在同一浏览器配置内。能使用已解锁配置的人仍可在面板查看记录。
- **导出的 JSON 备份不加密。** 导出前会提示你。备份包含完成记录和导出时间，可能会透露作者和帖子信息，不含视频文件、视频直链或完整磁盘路径。请妥善保管备份。
- 在设置中选择「清空记录」会删除已完成的记录，正在下载的任务仍可继续。「停用识别」保留原有记录和设置。你也可以在浏览器扩展管理页限制网站访问或禁用扩展，随后关闭或刷新相关页面。移除扩展可清除该配置下的扩展本地数据。已下载的视频、导出的备份和浏览器自己的历史记录需分别删除。

## 联系

可以通过 [Framekeep 的 GitHub Issues](https://github.com/YUEYANNE/Framekeep/issues) 提出一般隐私问题。公开讨论中请勿附带账号信息、私人链接、下载记录或备份文件。

---

## English

This policy covers version 1.6.0 of Framekeep for Microsoft Edge and Google Chrome.

Framekeep helps you save X videos you have permission to download and manage your download history on your device. It requires no separate account. The developer operates no data server for the extension and does not receive your browsing history, download records or videos through it.

The toolbar popup asks you to opt in on first use. Framekeep enables video detection on supported X and Twitter pages only after you agree. Turning it off in settings prevents the detection scripts from loading on new pages. Tabs that were already open may continue to identify videos locally until you reload or close them.

### Information the extension uses

| When | Information and purpose |
| --- | --- |
| Browsing X or Twitter after opting in | To show the download button, identify quality options and mark saved videos, Framekeep automatically examines post data, player information and relevant responses already loaded by the site. This can happen before you click download, including on timelines, search results, likes and bookmarks. Page memory temporarily holds post and media IDs, author handles, thumbnail and video URLs, resolutions and bitrates. |
| Clicking the toolbar icon | Framekeep checks the active tab's URL and ID to choose the in-page panel or the browser popup. On other ordinary sites, it requests temporary access only when you click the icon to display the panel. It does not keep those page URLs or look for videos on those sites. |
| Downloading and viewing records | The browser handles file transfers. Framekeep checks task IDs and status, then stores media identifiers, post IDs, available author handles, filenames and completion times locally for duplicate detection, search and links to original posts. Search terms filter records locally. |
| Importing, exporting and changing settings | Only when you choose to import does Framekeep read the selected JSON backup or search the browser's completed downloads for specific X video URLs and filter results by the previous extension's ID. It also saves the opt-in state, quality preferences, a relative download folder, appearance and opacity locally. |

On X pages, the extension passes media details such as playback URLs to its detection script through page events. Other scripts on the same page may observe these events. When verifying or importing downloads, the browser may provide full file paths and download URLs. Framekeep extracts filenames and media identifiers and excludes the full paths and URLs from completed records.

### Network requests

- If a video URL is missing when you request a download or quality options, Framekeep may send the post ID and a derived parameter over HTTPS to X's public embed service at `cdn.syndication.twimg.com`. This request omits cookies and the referring page address.
- If needed, Framekeep may open the original post at `x.com` in a background tab. The URL contains the post ID and may include the author's handle. As in a normal visit, the browser may use your existing X session and record the visit in browsing history. Framekeep normally closes this temporary tab when finished. Following a record's original-post link also takes you to X.
- The browser requests the selected MP4 from `video.twimg.com`. As with other network connections, X and its content delivery services can receive the requested URL, your IP address and routine connection information. See the [X Privacy Policy](https://x.com/privacy).
- Following the privacy, source or feedback links opens GitHub. GitHub receives a page request and standard connection information as described in the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement). Framekeep does not attach local download records to these links.

Framekeep does not read login cookies, passwords or authorization headers. It uses no external video extraction service, advertising or usage analytics. It does not sell user data. Framekeep follows the [Chrome Web Store User Data Policy's Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). It uses data obtained through browser APIs only for the download and history features described here. It does not use that data for advertising, profiling or credit decisions.

### Access, retention and deletion

- Use the toolbar panel to view, search or export records and change settings. The page cache lasts at most for the lifetime of the document. Pending tasks are removed from the local queue when Framekeep reconciles completion, cancellation or interruption.
- Saved records and preferences stay in the current browser profile's extension storage without automatic expiry. Moving or deleting files or clearing the browser's download list leaves saved markers intact. Framekeep does not sync records across browsers.
- Framekeep encrypts local download records, pending tasks, quality preferences and the download folder preference with AES-GCM. The non-extractable key and encrypted data reside in the same browser profile. Someone with access to your unlocked profile can still view records through the panel.
- **Exported JSON backups are unencrypted.** You will see a warning before export. A backup contains completed records and the export time. It may identify authors and posts. It excludes video files, direct video URLs and full file paths. Keep backups private.
- Clear records in Settings to remove completed entries. Downloads in progress can continue. Turning off detection preserves existing records and settings. To limit access, change site permissions or disable the extension in the browser's extension manager, then close or reload affected pages. Removing the extension clears its local data in that profile. Delete saved videos, exported files and the browser's own history separately.

### Contact

For general privacy questions, use [Framekeep’s GitHub Issues](https://github.com/YUEYANNE/Framekeep/issues). Please keep account details, private links, download records and backups out of public posts.
