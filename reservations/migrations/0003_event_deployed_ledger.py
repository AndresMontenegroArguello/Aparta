from django.core.validators import MaxValueValidator
from django.db import migrations, models

class Migration(migrations.Migration):
    dependencies = [('reservations', '0002_alter_guest_memo')]
    operations = [migrations.AddField(model_name='event', name='deployed_ledger', field=models.PositiveBigIntegerField(default=0, validators=[MaxValueValidator(4294967295)]))]
