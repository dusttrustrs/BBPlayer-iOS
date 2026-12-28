import Foundation

// 队列中所有有关 index 的操作都是以 backingQueue 为准的
class OrpheusQueueManager {
    private static let queueGroupingKey = "orpheus.queue.groupBundleShuffleEnabled"
    private static let intraGroupShuffleKey = "orpheus.queue.intraGroupShuffleEnabled"
    static weak var sharedActive: OrpheusQueueManager?

    static var isQueueGroupingEnabled: Bool {
        get {
            if UserDefaults.standard.object(forKey: queueGroupingKey) == nil {
                return true
            }
            return UserDefaults.standard.bool(forKey: queueGroupingKey)
        }
        set {
            UserDefaults.standard.set(newValue, forKey: queueGroupingKey)
        }
    }

    static var isIntraGroupShuffleEnabled: Bool {
        get {
            return UserDefaults.standard.bool(forKey: intraGroupShuffleKey)
        }
        set {
            UserDefaults.standard.set(newValue, forKey: intraGroupShuffleKey)
        }
    }

    private let lock = NSRecursiveLock()
    private var backingQueue: [Track] = []
    private var shuffleIndices: [Int]?
    private var currentIndex: Int = -1 // This is ALWAYS the index in backingQueue
    private var pendingShuffleInit: Bool = false
    private var intraGroupBagId: String?
    private var intraGroupBag: [Int] = []

    init() {
        Self.sharedActive = self
    }

    // MARK: - Static Global Helpers (invoked from ExpoOrpheusModule)

    private static func ensureActive() -> OrpheusQueueManager? {
        _ = OrpheusPlayerManager.shared
        return Self.sharedActive
    }

    private static func cloneTrack(_ src: Track, groupId: String?, groupTitle: String?) -> Track {
        var copy = Track()
        copy.id = src.id
        copy.url = src.url
        copy.title = src.title
        copy.artist = src.artist
        copy.artwork = src.artwork
        copy.duration = src.duration
        copy.groupId = (groupId?.isEmpty == false) ? groupId : nil
        copy.groupTitle = (groupTitle?.isEmpty == false) ? groupTitle : nil
        return copy
    }

    static func setGroupingEnabledGlobal(_ enabled: Bool) {
        if let mgr = ensureActive() {
            mgr.setGroupingEnabled(enabled)
        } else {
            Self.isQueueGroupingEnabled = enabled
        }
        notifyQueueChanged()
    }

    static func setIntraGroupShuffleEnabledGlobal(_ enabled: Bool) {
        if let mgr = ensureActive() {
            mgr.setIntraGroupShuffleEnabled(enabled)
        } else {
            Self.isIntraGroupShuffleEnabled = enabled
        }
    }

    static func groupTracksGlobal(at indices: [Int], title: String?) -> String {
        guard let mgr = ensureActive() else { return "" }
        let gid = mgr.groupTracks(at: indices, title: title)
        if !gid.isEmpty {
            notifyQueueChanged()
        }
        return gid
    }

    static func ungroupTracksGlobal(groupId: String) {
        guard let mgr = ensureActive() else { return }
        if mgr.ungroupTracks(groupId: groupId) {
            notifyQueueChanged()
        }
    }

    static func ungroupIndicesGlobal(at indices: [Int]) {
        guard let mgr = ensureActive() else { return }
        if mgr.ungroupIndices(indices) {
            notifyQueueChanged()
        }
    }

    static func renameGroupGlobal(groupId: String, title: String) {
        guard let mgr = ensureActive() else { return }
        if mgr.renameGroup(groupId: groupId, title: title) {
            notifyQueueChanged()
        }
    }

    static func skipToNextGroupGlobal() -> Bool {
        guard let mgr = ensureActive() else { return false }
        let mode = OrpheusPlayerManager.shared.repeatMode
        guard let targetIndex = mgr.getNextGroupSkipIndex(repeatMode: mode) else { return false }
        OrpheusPlayerManager.shared.skipTo(index: targetIndex)
        return true
    }

    static func skipToPreviousGroupGlobal() -> Bool {
        guard let mgr = ensureActive() else { return false }
        let mode = OrpheusPlayerManager.shared.repeatMode
        guard let targetIndex = mgr.getPreviousGroupSkipIndex(repeatMode: mode) else { return false }
        OrpheusPlayerManager.shared.skipTo(index: targetIndex)
        return true
    }

    private static func notifyQueueChanged() {
        if let mgr = Self.sharedActive {
            let snapshot = mgr.getQueue()
            GeneralStorage.shared.saveQueue(snapshot)
        }
        DispatchQueue.main.async {
            OrpheusPlayerManager.shared.onQueueChanged?()
        }
    }

    // MARK: - Getters

    func getQueue() -> [Track] {
        lock.lock()
        defer { lock.unlock() }
        return backingQueue
    }

    func getCurrentTrack() -> Track? {
        lock.lock()
        defer { lock.unlock() }
        guard currentIndex >= 0 && currentIndex < backingQueue.count else { return nil }
        return backingQueue[currentIndex]
    }

    func getCurrentIndex() -> Int {
        lock.lock()
        defer { lock.unlock() }
        return currentIndex
    }

    func getQueueCount() -> Int {
        lock.lock()
        defer { lock.unlock() }
        return backingQueue.count
    }

    func isShuffled() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return shuffleIndices != nil
    }

    // MARK: - Queue Operations

    func setQueue(_ tracks: [Track], startFromIndex: Int, inputShuffleMode: Bool) {
        lock.lock()
        defer { lock.unlock() }
        backingQueue = tracks
        resetIntraGroupBagLocked()

        if inputShuffleMode {
            let anchor: Int? = (startFromIndex >= 0 && startFromIndex < tracks.count) ? startFromIndex : nil
            let newShuffle = buildShuffledIndices(anchorBackingIndex: anchor)
            shuffleIndices = newShuffle
            pendingShuffleInit = false

            if let anchor = anchor {
                currentIndex = anchor
            } else {
                currentIndex = newShuffle.first ?? (tracks.isEmpty ? -1 : 0)
            }
        } else {
            shuffleIndices = nil
            pendingShuffleInit = false
            if tracks.isEmpty {
                currentIndex = -1
            } else if startFromIndex >= 0 && startFromIndex < tracks.count {
                currentIndex = startFromIndex
            } else {
                currentIndex = 0
            }
        }
    }

    func setShuffleMode(_ enabled: Bool) {
        lock.lock()
        defer { lock.unlock() }
        if enabled {
            if backingQueue.isEmpty {
                pendingShuffleInit = true
            } else if shuffleIndices == nil {
                generateShuffleIndices()
            }
        } else {
            shuffleIndices = nil
            pendingShuffleInit = false
        }
    }

    func setGroupingEnabled(_ enabled: Bool) {
        lock.lock()
        defer { lock.unlock() }
        Self.isQueueGroupingEnabled = enabled
        if shuffleIndices != nil && !backingQueue.isEmpty {
            let anchor: Int? = (currentIndex >= 0 && currentIndex < backingQueue.count) ? currentIndex : nil
            shuffleIndices = buildShuffledIndices(anchorBackingIndex: anchor)
        }
    }

    func setIntraGroupShuffleEnabled(_ enabled: Bool) {
        lock.lock()
        defer { lock.unlock() }
        Self.isIntraGroupShuffleEnabled = enabled
        resetIntraGroupBagLocked()
    }

    private func resetIntraGroupBagLocked() {
        intraGroupBagId = nil
        intraGroupBag.removeAll()
    }

    private func ensureIntraGroupBagLocked(groupId: String, anchorIndex: Int) -> [Int] {
        var members: [Int] = []
        for i in 0..<backingQueue.count {
            if backingQueue[i].groupId == groupId {
                members.append(i)
            }
        }
        guard members.count >= 2 else {
            resetIntraGroupBagLocked()
            return []
        }

        if intraGroupBagId == groupId &&
            intraGroupBag.count == members.count &&
            Set(intraGroupBag) == Set(members) &&
            intraGroupBag.contains(anchorIndex) {
            return intraGroupBag
        }

        let others = members.filter { $0 != anchorIndex }.shuffled()
        let bag = [anchorIndex] + others
        intraGroupBagId = groupId
        intraGroupBag = bag
        return bag
    }

    private func peekIntraGroupIndexLocked(step: Int) -> Int? {
        guard Self.isIntraGroupShuffleEnabled,
              let gid = currentGroupIdIfGroupedLocked() else {
            return nil
        }
        let bag = ensureIntraGroupBagLocked(groupId: gid, anchorIndex: currentIndex)
        guard bag.count >= 2,
              let pos = bag.firstIndex(of: currentIndex) else {
            return nil
        }
        let nextPos = ((pos + step) % bag.count + bag.count) % bag.count
        return bag[nextPos]
    }

    private func generateShuffleIndices() {
        guard !backingQueue.isEmpty else { return }
        let anchor: Int? = (currentIndex >= 0 && currentIndex < backingQueue.count) ? currentIndex : nil
        shuffleIndices = buildShuffledIndices(anchorBackingIndex: anchor)
    }

    private static func isCustomGroup(_ groupId: String?) -> Bool {
        guard let gid = groupId, !gid.isEmpty else { return false }
        return gid.hasPrefix("custom::")
    }

    private static func effectiveShuffleGroupId(for track: Track) -> String? {
        guard let gid = track.groupId, !gid.isEmpty else { return nil }
        if isCustomGroup(gid) {
            return gid
        }
        return isQueueGroupingEnabled ? gid : nil
    }

    private func buildShuffledIndices(anchorBackingIndex: Int?) -> [Int] {
        guard !backingQueue.isEmpty else { return [] }

        var units: [[Int]] = []
        var groupUnitIndex: [String: Int] = [:]

        for i in 0..<backingQueue.count {
            if let gid = Self.effectiveShuffleGroupId(for: backingQueue[i]) {
                if let existingPos = groupUnitIndex[gid] {
                    units[existingPos].append(i)
                } else {
                    groupUnitIndex[gid] = units.count
                    units.append([i])
                }
            } else {
                units.append([i])
            }
        }

        if let anchor = anchorBackingIndex, anchor >= 0, anchor < backingQueue.count,
           let anchorUnitPos = units.firstIndex(where: { $0.contains(anchor) }) {
            let anchorBlock = units.remove(at: anchorUnitPos)
            var shuffledOthers = units.shuffled()
            shuffledOthers.insert(anchorBlock, at: 0)
            return shuffledOthers.flatMap { $0 }
        }

        return units.shuffled().flatMap { $0 }
    }

    func setRepeatMode(_ mode: RepeatMode) {
        // Queue manager might not need to store this if we pass it in next/prev methods
    }

    // MARK: - Group Mutations

    func groupTracks(at indices: [Int], title: String?) -> String {
        lock.lock()
        defer { lock.unlock() }

        let validSorted = Array(Set(indices.filter { $0 >= 0 && $0 < backingQueue.count })).sorted()
        guard validSorted.count >= 2 else { return "" }

        let selectedSet = Set(validSorted)
        let oldCurrentIndex = currentIndex
        let indexedItems = backingQueue.enumerated().map { (orig: $0.offset, track: $0.element) }

        let newGroupId = "custom::\(UUID().uuidString)"
        let trimmedTitle = title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let fallbackTitle = backingQueue[validSorted[0]].title?.trimmingCharacters(in: .whitespacesAndNewlines)
        let finalTitle = !trimmedTitle.isEmpty ? trimmedTitle : ((fallbackTitle?.isEmpty == false ? fallbackTitle! : "自定义分组"))

        let selectedItems: [(orig: Int, track: Track)] = validSorted.map { idx in
            let copy = Self.cloneTrack(indexedItems[idx].track, groupId: newGroupId, groupTitle: finalTitle)
            return (orig: idx, track: copy)
        }

        var reordered = indexedItems.filter { !selectedSet.contains($0.orig) }
        let insertPos = min(validSorted[0], reordered.count)
        reordered.insert(contentsOf: selectedItems, at: insertPos)

        backingQueue = reordered.map { $0.track }
        cleanupOrphanCustomGroups()
        resetIntraGroupBagLocked()

        if oldCurrentIndex >= 0 {
            currentIndex = reordered.firstIndex(where: { $0.orig == oldCurrentIndex }) ?? (backingQueue.isEmpty ? -1 : 0)
        }

        if shuffleIndices != nil && !backingQueue.isEmpty {
            let anchor: Int? = (currentIndex >= 0 && currentIndex < backingQueue.count) ? currentIndex : nil
            shuffleIndices = buildShuffledIndices(anchorBackingIndex: anchor)
        }

        return newGroupId
    }

    func ungroupTracks(groupId: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard !groupId.isEmpty else { return false }

        var changed = false
        for i in 0..<backingQueue.count {
            if backingQueue[i].groupId == groupId {
                backingQueue[i] = Self.cloneTrack(backingQueue[i], groupId: nil, groupTitle: nil)
                changed = true
            }
        }
        guard changed else { return false }
        resetIntraGroupBagLocked()

        if shuffleIndices != nil && !backingQueue.isEmpty {
            let anchor: Int? = (currentIndex >= 0 && currentIndex < backingQueue.count) ? currentIndex : nil
            shuffleIndices = buildShuffledIndices(anchorBackingIndex: anchor)
        }
        return true
    }

    func ungroupIndices(_ indices: [Int]) -> Bool {
        lock.lock()
        defer { lock.unlock() }

        let valid = Set(indices.filter { $0 >= 0 && $0 < backingQueue.count })
        guard !valid.isEmpty else { return false }

        var changed = false
        for idx in valid {
            if backingQueue[idx].groupId != nil {
                backingQueue[idx] = Self.cloneTrack(backingQueue[idx], groupId: nil, groupTitle: nil)
                changed = true
            }
        }
        if cleanupOrphanCustomGroups() {
            changed = true
        }
        guard changed else { return false }
        resetIntraGroupBagLocked()

        if shuffleIndices != nil && !backingQueue.isEmpty {
            let anchor: Int? = (currentIndex >= 0 && currentIndex < backingQueue.count) ? currentIndex : nil
            shuffleIndices = buildShuffledIndices(anchorBackingIndex: anchor)
        }
        return true
    }

    func renameGroup(groupId: String, title: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !groupId.isEmpty, !trimmed.isEmpty else { return false }

        var changed = false
        for i in 0..<backingQueue.count {
            if backingQueue[i].groupId == groupId && backingQueue[i].groupTitle != trimmed {
                backingQueue[i] = Self.cloneTrack(backingQueue[i], groupId: groupId, groupTitle: trimmed)
                changed = true
            }
        }
        return changed
    }

    @discardableResult
    private func cleanupOrphanCustomGroups() -> Bool {
        var counts: [String: Int] = [:]
        for track in backingQueue {
            if let gid = track.groupId, gid.hasPrefix("custom::") {
                counts[gid, default: 0] += 1
            }
        }
        var changed = false
        for i in 0..<backingQueue.count {
            if let gid = backingQueue[i].groupId, gid.hasPrefix("custom::"), (counts[gid] ?? 0) < 2 {
                backingQueue[i] = Self.cloneTrack(backingQueue[i], groupId: nil, groupTitle: nil)
                changed = true
            }
        }
        return changed
    }

    // MARK: - Navigation

    func getNextIndex(repeatMode: RepeatMode) -> Int? {
        lock.lock()
        defer { lock.unlock() }
        guard !backingQueue.isEmpty else { return nil }

        if let intraNext = peekIntraGroupIndexLocked(step: 1) {
            return intraNext
        }

        let playbackIndex = getPlaybackIndex(for: currentIndex)
        var nextPlaybackIndex = playbackIndex + 1

        if nextPlaybackIndex >= backingQueue.count {
            if repeatMode == .queue || repeatMode == .track {
                nextPlaybackIndex = 0
            } else {
                return nil
            }
        }

        return getBackingIndex(from: nextPlaybackIndex)
    }

    func getPreviousIndex(repeatMode: RepeatMode) -> Int? {
        lock.lock()
        defer { lock.unlock() }
        guard !backingQueue.isEmpty else { return nil }

        if let intraPrev = peekIntraGroupIndexLocked(step: -1) {
            return intraPrev
        }

        let playbackIndex = getPlaybackIndex(for: currentIndex)
        var prevPlaybackIndex = playbackIndex - 1

        if prevPlaybackIndex < 0 {
            if repeatMode == .queue || repeatMode == .track {
                prevPlaybackIndex = backingQueue.count - 1
            } else {
                return nil
            }
        }

        return getBackingIndex(from: prevPlaybackIndex)
    }

    private func currentGroupIdIfGroupedLocked() -> String? {
        guard currentIndex >= 0, currentIndex < backingQueue.count else { return nil }
        guard let gid = backingQueue[currentIndex].groupId, !gid.isEmpty else { return nil }
        var count = 0
        for track in backingQueue {
            if track.groupId == gid {
                count += 1
                if count >= 2 { return gid }
            }
        }
        return nil
    }

    func getNextGroupSkipIndex(repeatMode: RepeatMode) -> Int? {
        lock.lock()
        defer { lock.unlock() }
        guard !backingQueue.isEmpty,
              let currentGid = currentGroupIdIfGroupedLocked() else { return nil }

        let total = shuffleIndices?.count ?? backingQueue.count
        guard total > 1 else { return nil }
        let playbackIndex = getPlaybackIndex(for: currentIndex)
        guard playbackIndex >= 0 else { return nil }

        let shouldWrap = (repeatMode == .queue || repeatMode == .track)
        for step in 1..<total {
            let rawPos = playbackIndex + step
            if !shouldWrap && rawPos >= total {
                return nil
            }
            let candidatePlaybackPos = rawPos % total
            if let backingIdx = getBackingIndex(from: candidatePlaybackPos),
               backingIdx >= 0, backingIdx < backingQueue.count,
               backingQueue[backingIdx].groupId != currentGid {
                return backingIdx
            }
        }
        return nil
    }

    func getPreviousGroupSkipIndex(repeatMode: RepeatMode) -> Int? {
        lock.lock()
        defer { lock.unlock() }
        guard !backingQueue.isEmpty,
              let currentGid = currentGroupIdIfGroupedLocked() else { return nil }

        let total = shuffleIndices?.count ?? backingQueue.count
        guard total > 1 else { return nil }
        let playbackIndex = getPlaybackIndex(for: currentIndex)
        guard playbackIndex >= 0 else { return nil }

        let shouldWrap = (repeatMode == .queue || repeatMode == .track)
        for step in 1..<total {
            let rawPos = playbackIndex - step
            if !shouldWrap && rawPos < 0 {
                return nil
            }
            let candidatePlaybackPos = ((rawPos % total) + total) % total
            if let backingIdx = getBackingIndex(from: candidatePlaybackPos),
               backingIdx >= 0, backingIdx < backingQueue.count,
               backingQueue[backingIdx].groupId != currentGid {
                return backingIdx
            }
        }
        return nil
    }

    func skipTo(backingIndex: Int) {
        lock.lock()
        defer { lock.unlock() }
        if backingIndex >= 0 && backingIndex < backingQueue.count {
            let wrappedIntraCycle = Self.isIntraGroupShuffleEnabled &&
                intraGroupBagId != nil &&
                intraGroupBag.count > 2 &&
                currentIndex == intraGroupBag.last &&
                backingIndex == intraGroupBag.first

            if wrappedIntraCycle {
                intraGroupBag = [backingIndex] + intraGroupBag.dropFirst().shuffled()
            }

            currentIndex = backingIndex

            if Self.isIntraGroupShuffleEnabled, let gid = currentGroupIdIfGroupedLocked() {
                if gid != intraGroupBagId {
                    _ = ensureIntraGroupBagLocked(groupId: gid, anchorIndex: backingIndex)
                }
            } else {
                resetIntraGroupBagLocked()
            }
        }
    }

    /// Keeps the current track and its playback index unchanged while reversing only
    /// the tracks that have not played yet. Shuffle traversal has no stable direction.
    func reverseRemainingQueue() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard shuffleIndices == nil,
              currentIndex >= 0,
              currentIndex < backingQueue.count - 1 else {
            return false
        }

        let remainingRange = (currentIndex + 1)..<backingQueue.count
        backingQueue.replaceSubrange(
            remainingRange,
            with: backingQueue[remainingRange].reversed()
        )
        resetIntraGroupBagLocked()
        return true
    }

    // MARK: - Modification

    func moveTrack(fromIndex: Int, toIndex: Int) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard backingQueue.indices.contains(fromIndex),
              backingQueue.indices.contains(toIndex),
              fromIndex != toIndex else { return false }

        let track = backingQueue.remove(at: fromIndex)
        backingQueue.insert(track, at: toIndex)

        func shiftedIndex(_ index: Int) -> Int {
            if index == fromIndex { return toIndex }
            if fromIndex < toIndex && index > fromIndex && index <= toIndex { return index - 1 }
            if toIndex < fromIndex && index >= toIndex && index < fromIndex { return index + 1 }
            return index
        }

        currentIndex = shiftedIndex(currentIndex)
        shuffleIndices = shuffleIndices?.map(shiftedIndex)
        resetIntraGroupBagLocked()
        return true
    }

    func removeTrack(at backingIndex: Int) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard backingQueue.indices.contains(backingIndex) else { return false }

        let wasCurrent = (backingIndex == currentIndex)
        var removedShufflePos: Int? = nil

        if let indices = shuffleIndices, let pos = indices.firstIndex(of: backingIndex) {
            removedShufflePos = pos
        }

        backingQueue.remove(at: backingIndex)

        if let indices = shuffleIndices {
            var newIndices = indices.filter { $0 != backingIndex }
            newIndices = newIndices.map { $0 > backingIndex ? $0 - 1 : $0 }
            shuffleIndices = newIndices
        }

        if backingIndex < currentIndex {
            currentIndex -= 1
        } else if wasCurrent {
            if backingQueue.isEmpty {
                currentIndex = -1
            } else {
                if currentIndex >= backingQueue.count {
                    currentIndex = 0
                }
                if let indices = shuffleIndices, let removedPos = removedShufflePos {
                    if !indices.isEmpty {
                        let nextPos = removedPos < indices.count ? removedPos : 0
                        currentIndex = indices[nextPos]
                    } else {
                        currentIndex = -1
                    }
                }
            }
        }

        cleanupOrphanCustomGroups()
        resetIntraGroupBagLocked()
        return wasCurrent
    }

    func append(tracks: [Track]) {
        lock.lock()
        defer { lock.unlock() }
        guard !tracks.isEmpty else { return }

        var existingIndexById: [String: Int] = [:]
        existingIndexById.reserveCapacity(backingQueue.count)
        for i in 0..<backingQueue.count {
            if existingIndexById[backingQueue[i].id] == nil {
                existingIndexById[backingQueue[i].id] = i
            }
        }

        var uniqueNewTracks: [Track] = []
        uniqueNewTracks.reserveCapacity(tracks.count)
        var seenIncomingIds = Set<String>()

        for track in tracks {
            if let existingIdx = existingIndexById[track.id] {
                let existing = backingQueue[existingIdx]
                if (existing.groupId == nil || existing.groupId?.isEmpty == true),
                   let newGid = track.groupId, !newGid.isEmpty {
                    backingQueue[existingIdx] = Self.cloneTrack(
                        existing,
                        groupId: newGid,
                        groupTitle: track.groupTitle
                    )
                }
                continue
            }
            if seenIncomingIds.contains(track.id) {
                continue
            }
            seenIncomingIds.insert(track.id)
            uniqueNewTracks.append(track)
        }

        guard !uniqueNewTracks.isEmpty else { return }

        let startIndex = backingQueue.count
        backingQueue.append(contentsOf: uniqueNewTracks)
        resetIntraGroupBagLocked()

        if pendingShuffleInit {
            generateShuffleIndices()
            pendingShuffleInit = false
        } else if var indices = shuffleIndices {
            var existingUnits: [[Int]] = []
            for idx in indices {
                guard idx >= 0 && idx < backingQueue.count else { continue }
                let gid = Self.effectiveShuffleGroupId(for: backingQueue[idx])
                if let gid = gid,
                   let lastIdx = existingUnits.last?.last,
                   lastIdx >= 0 && lastIdx < backingQueue.count,
                   Self.effectiveShuffleGroupId(for: backingQueue[lastIdx]) == gid {
                    existingUnits[existingUnits.count - 1].append(idx)
                } else {
                    existingUnits.append([idx])
                }
            }

            var newUnits: [[Int]] = []
            var groupUnitIndex: [String: Int] = [:]
            for offset in 0..<uniqueNewTracks.count {
                let backingIdx = startIndex + offset
                if let gid = Self.effectiveShuffleGroupId(for: uniqueNewTracks[offset]) {
                    if let existingPos = groupUnitIndex[gid] {
                        newUnits[existingPos].append(backingIdx)
                    } else {
                        groupUnitIndex[gid] = newUnits.count
                        newUnits.append([backingIdx])
                    }
                } else {
                    newUnits.append([backingIdx])
                }
            }

            for unit in newUnits {
                let insertPos = Int.random(in: 0...existingUnits.count)
                existingUnits.insert(unit, at: insertPos)
            }
            indices = existingUnits.flatMap { $0 }
            shuffleIndices = indices
        }
    }

    func insertNext(track: Track) {
        lock.lock()
        defer { lock.unlock() }
        if backingQueue.isEmpty {
            backingQueue = [track]
            currentIndex = 0
            resetIntraGroupBagLocked()
            return
        }

        let insertIndex = currentIndex + 1
        backingQueue.insert(track, at: insertIndex)
        resetIntraGroupBagLocked()

        if var indices = shuffleIndices {
            for i in 0..<indices.count {
                if indices[i] >= insertIndex {
                    indices[i] += 1
                }
            }

            let currentPlaybackPos = getPlaybackIndex(for: currentIndex)
            let targetPlaybackPos = max(0, min(indices.count, currentPlaybackPos + 1))
            indices.insert(insertIndex, at: targetPlaybackPos)
            shuffleIndices = indices
        }
    }

    func clear() {
        lock.lock()
        defer { lock.unlock() }
        backingQueue.removeAll()
        shuffleIndices = nil
        currentIndex = -1
        pendingShuffleInit = false
        resetIntraGroupBagLocked()
    }

    // MARK: - Helpers

    private func getPlaybackIndex(for backingIndex: Int) -> Int {
        if let indices = shuffleIndices {
            return indices.firstIndex(of: backingIndex) ?? -1
        }
        return backingIndex
    }

    private func getBackingIndex(from playbackIndex: Int) -> Int? {
        if let indices = shuffleIndices {
            guard playbackIndex >= 0 && playbackIndex < indices.count else { return nil }
            return indices[playbackIndex]
        }
        guard playbackIndex >= 0 && playbackIndex < backingQueue.count else { return nil }
        return playbackIndex
    }
}
