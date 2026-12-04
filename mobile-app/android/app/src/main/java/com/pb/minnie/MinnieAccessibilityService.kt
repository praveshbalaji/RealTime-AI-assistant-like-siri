package com.pb.minnie

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

class MinnieAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: MinnieAccessibilityService? = null
            private set
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Live event stream stays active so rootInActiveWindow & windows remain fresh
    }

    override fun onInterrupt() {}

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    private fun activeRoots(): List<AccessibilityNodeInfo> {
        val roots = mutableListOf<AccessibilityNodeInfo>()
        try {
            for (win in windows) {
                val r = win.root ?: continue
                if (r.packageName?.toString() == packageName) continue
                roots.add(r)
            }
        } catch (_: Throwable) {}
        if (roots.isEmpty()) {
            rootInActiveWindow?.let {
                if (it.packageName?.toString() != packageName) roots.add(it)
            }
        }
        return roots
    }

    private fun collectNodes(root: AccessibilityNodeInfo, out: MutableList<AccessibilityNodeInfo>) {
        out.add(root)
        for (i in 0 until root.childCount) {
            root.getChild(i)?.let { collectNodes(it, out) }
        }
    }

    private fun allNodes(): List<AccessibilityNodeInfo> {
        val out = mutableListOf<AccessibilityNodeInfo>()
        for (r in activeRoots()) collectNodes(r, out)
        return out
    }

    fun readScreenSnapshot(maxLines: Int = 65): String {
        val nodes = allNodes()
        if (nodes.isEmpty()) return ""
        val pkg = nodes.firstOrNull()?.packageName?.toString() ?: "unknown"
        val seen = LinkedHashSet<String>()
        seen.add("APP: $pkg")
        for (n in nodes) {
            if (!n.isVisibleToUser) continue
            val t = n.text?.toString()?.trim().orEmpty()
            val d = n.contentDescription?.toString()?.trim().orEmpty()
            val h = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) n.hintText?.toString()?.trim().orEmpty() else ""
            val label = when {
                t.isNotEmpty() -> t
                d.isNotEmpty() -> d
                h.isNotEmpty() -> "Input($h)"
                else -> ""
            }
            if (label.isNotEmpty()) {
                val tag = when {
                    n.isEditable -> "[Field]"
                    n.isCheckable -> if (n.isChecked) "[Toggle:ON]" else "[Toggle:OFF]"
                    n.isClickable -> "[Btn]"
                    else -> ""
                }
                val entry = if (tag.isNotEmpty()) "$tag $label" else label
                seen.add(entry)
                if (seen.size >= maxLines) break
            }
        }
        return seen.joinToString("\n")
    }

    fun writeOrOverwriteText(fieldHint: String?, newText: String): Boolean {
        val nodes = allNodes().filter { it.isVisibleToUser }
        val editables = nodes.filter { it.isEditable }
        if (editables.isEmpty()) return false

        val hintLower = fieldHint?.trim()?.lowercase().orEmpty()
        val target = if (hintLower.isNotEmpty()) {
            editables.firstOrNull { n ->
                val h = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) n.hintText?.toString().orEmpty() else ""
                val combined = "${n.text ?: ""} ${n.contentDescription ?: ""} $h ${n.viewIdResourceName ?: ""}".lowercase()
                combined.contains(hintLower)
            } ?: editables.firstOrNull { it.isFocused } ?: editables.first()
        } else {
            editables.firstOrNull { it.isFocused } ?: editables.lastOrNull() ?: editables.first()
        }

        target.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        target.performAction(AccessibilityNodeInfo.ACTION_CLICK)

        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, newText)
        }
        if (target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) {
            return true
        }

        // Clipboard + ACTION_PASTE fallback for WebView/custom editors
        return try {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("minnie", newText))
            val curLen = target.text?.length ?: 0
            if (curLen > 0) {
                val sel = Bundle().apply {
                    putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, 0)
                    putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, curLen)
                }
                target.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, sel)
            }
            target.performAction(AccessibilityNodeInfo.ACTION_PASTE)
        } catch (_: Throwable) {
            false
        }
    }

    private fun tapBounds(node: AccessibilityNodeInfo): Boolean {
        val rect = Rect()
        node.getBoundsInScreen(rect)
        if (rect.isEmpty) return false
        val path = Path().apply {
            moveTo(rect.exactCenterX(), rect.exactCenterY())
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, 45L))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun clickNodeOrParent(node: AccessibilityNodeInfo): Boolean {
        var cur: AccessibilityNodeInfo? = node
        for (depth in 0..5) {
            if (cur == null) break
            if (cur.isClickable && cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                return true
            }
            cur = cur.parent
        }
        return tapBounds(node)
    }

    fun clickOrToggleControl(label: String, kind: String = "button", desiredState: String = "toggle"): String? {
        val query = label.trim().lowercase()
        if (query.isEmpty()) return null
        val nodes = allNodes().filter { it.isVisibleToUser }

        val match = nodes.firstOrNull { n ->
            val t = n.text?.toString()?.trim().orEmpty()
            val d = n.contentDescription?.toString()?.trim().orEmpty()
            val cls = n.className?.toString()?.lowercase().orEmpty()
            val textHit = t.lowercase() == query || d.lowercase() == query ||
                t.lowercase().contains(query) || d.lowercase().contains(query)
            if (!textHit) return@firstOrNull false
            when (kind) {
                "radio" -> cls.contains("radio") || n.isCheckable || (n.parent?.isCheckable == true)
                else -> true
            }
        } ?: return null

        val matchLabel = match.text?.toString()?.trim().takeUnless { it.isNullOrEmpty() }
            ?: match.contentDescription?.toString()?.trim().orEmpty().ifEmpty { label }

        if (kind == "toggle") {
            val checkNode = when {
                match.isCheckable -> match
                match.parent?.isCheckable == true -> match.parent
                else -> null
            }
            if (checkNode != null) {
                val curOn = checkNode.isChecked
                val skip = (desiredState == "on" && curOn) || (desiredState == "off" && !curOn)
                if (skip) return matchLabel
                clickNodeOrParent(checkNode)
                return matchLabel
            }
        }

        clickNodeOrParent(match)
        return matchLabel
    }

    fun selectDropdownOption(dropdownHint: String?, option: String): Boolean {
        val hint = dropdownHint?.trim().orEmpty()
        if (hint.isNotEmpty()) {
            clickOrToggleControl(hint, "button", "toggle")
            Thread.sleep(280)
        }
        val clicked = clickOrToggleControl(option, "button", "toggle")
        return clicked != null
    }

    fun scrollScreen(direction: String): Boolean {
        val down = !direction.equals("up", ignoreCase = true)
        val nodes = allNodes().filter { it.isVisibleToUser && it.isScrollable }
        val action = if (down) AccessibilityNodeInfo.ACTION_SCROLL_FORWARD else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
        for (n in nodes) {
            if (n.performAction(action)) return true
        }
        val dm = resources.displayMetrics
        val cx = dm.widthPixels * 0.5f
        val startY = if (down) dm.heightPixels * 0.72f else dm.heightPixels * 0.30f
        val endY = if (down) dm.heightPixels * 0.28f else dm.heightPixels * 0.75f
        val path = Path().apply {
            moveTo(cx, startY)
            lineTo(cx, endY)
        }
        return dispatchGesture(
            GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(path, 0L, 240L))
                .build(),
            null,
            null,
        )
    }

    fun performNav(name: String): Boolean {
        val lower = name.trim().lowercase()
        val id = when {
            lower.contains("home") -> GLOBAL_ACTION_HOME
            lower.contains("recent") -> GLOBAL_ACTION_RECENTS
            lower.contains("notif") -> GLOBAL_ACTION_NOTIFICATIONS
            else -> GLOBAL_ACTION_BACK
        }
        return performGlobalAction(id)
    }
}
