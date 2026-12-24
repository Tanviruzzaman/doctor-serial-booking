import 'package:flutter/material.dart';

import '../api.dart';
import 'queue_screen.dart';

const _reasons = {
  'FULL': 'No serial left for this date.',
  'NO_SCHEDULE': 'The doctor does not sit on this day.',
  'DATE_IN_PAST': 'This date has passed.',
  'DATE_TOO_FAR': 'This date is too far ahead.',
};

class DoctorDetailScreen extends StatefulWidget {
  const DoctorDetailScreen({super.key, required this.doctorId});
  final int doctorId;

  @override
  State<DoctorDetailScreen> createState() => _DoctorDetailScreenState();
}

class _DoctorDetailScreenState extends State<DoctorDetailScreen> {
  Map<String, dynamic>? _doctor;
  Map<String, dynamic>? _slots;
  String _date = todayDhaka();
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _loadDoctor();
    _loadSlots();
  }

  Future<void> _loadDoctor() async {
    try {
      final d = await Api.instance.get('/doctors/${widget.doctorId}');
      setState(() => _doctor = d as Map<String, dynamic>);
    } catch (e) {
      setState(() => _error = e.toString());
    }
  }

  Future<void> _loadSlots() async {
    setState(() => _slots = null);
    try {
      final s = await Api.instance.get('/doctors/${widget.doctorId}/slots?date=$_date');
      setState(() => _slots = s as Map<String, dynamic>);
    } catch (e) {
      setState(() => _error = e.toString());
    }
  }

  Future<void> _pickDate() async {
    final today = DateTime.parse(todayDhaka());
    final picked = await showDatePicker(
      context: context,
      initialDate: DateTime.parse(_date),
      firstDate: today,
      lastDate: today.add(const Duration(days: 30)),
    );
    if (picked == null) return;
    _date = ymd(picked);
    _loadSlots();
  }

  Future<void> _book() async {
    setState(() => _busy = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      final a = await Api.instance.post('/appointments', {'doctor_id': widget.doctorId, 'date': _date});
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Serial booked'),
          content: Text('Your serial number is #${a['serial_no']} on ${a['date']}.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('OK')),
            FilledButton(
              onPressed: () {
                Navigator.pop(ctx);
                Navigator.push(context, MaterialPageRoute(
                  builder: (_) => QueueScreen(doctorId: widget.doctorId, date: _date, doctorName: _doctor?['name']),
                ));
              },
              child: const Text('See live queue'),
            ),
          ],
        ),
      );
      _loadSlots();
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = _doctor;
    final s = _slots;
    return Scaffold(
      appBar: AppBar(title: Text(d?['name'] ?? 'Doctor')),
      body: _error != null
          ? Center(child: Text(_error!))
          : d == null
              ? const Center(child: CircularProgressIndicator())
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    Text(d['name'], style: Theme.of(context).textTheme.headlineSmall),
                    Text('${d['specialty'] ?? ''} · Fee ৳${d['fee'] ?? '-'}'),
                    const SizedBox(height: 4),
                    Text(d['chamber'] ?? ''),
                    const SizedBox(height: 16),
                    Text('Weekly schedule', style: Theme.of(context).textTheme.titleMedium),
                    for (final x in (d['schedules'] as List<dynamic>))
                      ListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        title: Text(days[x['day_of_week'] as int]),
                        trailing: Text('${x['start_time']} – ${x['end_time']}'),
                      ),
                    const Divider(height: 32),
                    Text('Book a serial', style: Theme.of(context).textTheme.titleMedium),
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      onPressed: _pickDate,
                      icon: const Icon(Icons.calendar_today),
                      label: Text(_date),
                    ),
                    const SizedBox(height: 8),
                    if (s == null)
                      const LinearProgressIndicator()
                    else if (s['available'] == true)
                      Text('${s['remaining']} of ${s['schedule']['max_patients']} serials free',
                          style: const TextStyle(color: Colors.green))
                    else
                      Text(_reasons[s['reason']] ?? '${s['reason']}',
                          style: TextStyle(color: Theme.of(context).colorScheme.error)),
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: (_busy || s?['available'] != true) ? null : _book,
                      child: const Padding(padding: EdgeInsets.all(12), child: Text('Book serial')),
                    ),
                    TextButton(
                      onPressed: () => Navigator.push(context, MaterialPageRoute(
                        builder: (_) => QueueScreen(doctorId: widget.doctorId, date: _date, doctorName: d['name']),
                      )),
                      child: const Text('See live queue'),
                    ),
                  ],
                ),
    );
  }
}
