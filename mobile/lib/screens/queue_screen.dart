import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';

/// Live queue: "Now serving #7, you are #12". Refreshes every 10 seconds.
/// Push notifications (Firebase) come later; for now the screen itself tells
/// the patient when to start coming.
class QueueScreen extends StatefulWidget {
  const QueueScreen({super.key, required this.doctorId, required this.date, this.doctorName});
  final int doctorId;
  final String date;
  final String? doctorName;

  @override
  State<QueueScreen> createState() => _QueueScreenState();
}

class _QueueScreenState extends State<QueueScreen> {
  Map<String, dynamic>? _q;
  String? _error;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(const Duration(seconds: 10), (_) => _load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final q = await Api.instance.get('/queue/${widget.doctorId}?date=${widget.date}');
      if (!mounted) return;
      setState(() {
        _q = q as Map<String, dynamic>;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Widget _stat(String label, String value) {
    return Expanded(
      child: Column(
        children: [
          Text(label, style: const TextStyle(color: Colors.black54)),
          const SizedBox(height: 4),
          Text(value,
              style: TextStyle(
                  fontSize: 36, fontWeight: FontWeight.bold, color: Theme.of(context).colorScheme.primary)),
        ],
      ),
    );
  }

  Widget _mine(Map<String, dynamic> mine, bool paused) {
    final status = mine['status'];
    final before = mine['patients_before_you'] as int;
    String text;
    Color? color;
    if (status == 'in_progress') {
      text = 'It is your turn now. Please go in.';
      color = Colors.green;
    } else if (status == 'done') {
      text = 'Your visit is finished.';
    } else if (status == 'no_show') {
      text = 'You were marked as not present. Please talk to the staff.';
      color = Theme.of(context).colorScheme.error;
    } else {
      final who = before == 0 ? 'You are next.' : '$before patient${before == 1 ? '' : 's'} before you.';
      text = '$who\nEstimated wait: about ${mine['estimated_wait_minutes']} minutes'
          '${paused ? ' (queue paused, may be longer)' : ''}.';
      if (before <= 3) {
        text += '\nPlease start coming to the chamber.';
        color = Colors.green;
      }
    }
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Your serial: #${mine['serial_no']}', style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 8),
            Text(text, style: TextStyle(fontSize: 16, color: color)),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final q = _q;
    return Scaffold(
      appBar: AppBar(title: Text(widget.doctorName ?? 'Live queue')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(widget.date, style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 12),
            if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
            if (q == null && _error == null) const Center(child: CircularProgressIndicator()),
            if (q != null) ...[
              if (q['is_paused'] == true)
                const Card(
                  color: Color(0xFFFEF3C7),
                  child: ListTile(leading: Icon(Icons.pause_circle), title: Text('The queue is paused')),
                ),
              Card(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 20),
                  child: Row(children: [
                    _stat('Now serving', q['now_serving'] == null ? '–' : '#${q['now_serving']}'),
                    _stat('Waiting', '${q['waiting_count']}'),
                  ]),
                ),
              ),
              if (q['mine'] != null) _mine(q['mine'] as Map<String, dynamic>, q['is_paused'] == true),
              const SizedBox(height: 8),
              const Text('Updates every 10 seconds.', style: TextStyle(color: Colors.black54)),
            ],
          ],
        ),
      ),
    );
  }
}
